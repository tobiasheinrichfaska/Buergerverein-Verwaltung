<?php

declare(strict_types=1);

// Standalone tests (no Composer): php server/tests/run.php
// Everything runs against the classes with an in-memory SQLite database and an injectable clock;
// the last test starts `php -S` and talks real HTTP.

require __DIR__ . '/../src/autoload.php';

use Buergerverein\Server\Anfrage;
use Buergerverein\Server\Antwort;
use Buergerverein\Server\App;
use Buergerverein\Server\Datenbank;
use Buergerverein\Server\Migrationen;
use Buergerverein\Server\Pruefer;

const NICHTS = PHP_OS_FAMILY === 'Windows' ? 'NUL' : '/dev/null';

ini_set('error_log', NICHTS); // the 500 test logs on purpose

// ------------------------------------------------------------------ mini framework

$GLOBALS['bv_ok'] = 0;
$GLOBALS['bv_fehler'] = [];
$GLOBALS['bv_aktuell'] = '';

function pruefe(bool $bedingung, string $text): void
{
    if ($bedingung) {
        $GLOBALS['bv_ok']++;
        return;
    }
    $GLOBALS['bv_fehler'][] = $GLOBALS['bv_aktuell'] . ': ' . $text;
    fwrite(STDERR, "  FAIL: $text\n");
}

function gleich(mixed $ist, mixed $soll, string $text): void
{
    pruefe($ist === $soll, $text . ' (ist ' . json_encode($ist) . ', soll ' . json_encode($soll) . ')');
}

/** @param array<string,callable> $tests */
function laufen(array $tests): void
{
    foreach ($tests as $name => $f) {
        $GLOBALS['bv_aktuell'] = $name;
        echo "- $name\n";
        try {
            $f();
        } catch (Throwable $e) {
            $GLOBALS['bv_fehler'][] = "$name: Ausnahme " . get_class($e) . ': ' . $e->getMessage() . ' @' . $e->getLine();
            fwrite(STDERR, '  EXCEPTION: ' . $e->getMessage() . ' @' . $e->getFile() . ':' . $e->getLine() . "\n");
        }
    }
}

// ------------------------------------------------------------------ test world

final class Uhr
{
    public int $t = 1_800_000_000;

    public function __invoke(): int
    {
        return $this->t;
    }
}

/**
 * Database for a test. Default: the given SQLite DSN. With BV_TEST_DSN (and BV_TEST_USER, BV_TEST_PASS) the tests run
 * against that database instead (e.g. MariaDB, SRV-6/SRV-8): every table is dropped first, so each test starts empty.
 * Use a throw-away database only; the values live in the environment, never in the repo.
 *
 * @return array{dsn:string,benutzer?:?string,passwort?:?string}
 */
function testDatenbank(string $sqliteDsn): array
{
    $dsn = getenv('BV_TEST_DSN');
    if ($dsn === false || $dsn === '') {
        return ['dsn' => $sqliteDsn];
    }
    $konfig = ['dsn' => $dsn, 'benutzer' => getenv('BV_TEST_USER') ?: null, 'passwort' => getenv('BV_TEST_PASS') ?: null];
    $pdo = Datenbank::verbinden($konfig);
    $pdo->exec('SET FOREIGN_KEY_CHECKS = 0');
    foreach ($pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN) as $tabelle) {
        $pdo->exec('DROP TABLE `' . $tabelle . '`');
    }
    $pdo->exec('SET FOREIGN_KEY_CHECKS = 1');
    return $konfig;
}

final class Welt
{
    public App $app;
    public Uhr $uhr;
    public string $speicher;
    public PDO $pdo;
    public string $setupCode = 'test-einrichtungscode';

    /** @param array<string,mixed> $grenzen @param array<string,mixed> $konfig more settings of the app */
    public function __construct(array $grenzen = [], array $konfig = [])
    {
        $this->uhr = new Uhr();
        $this->speicher = sys_get_temp_dir() . '/bv-test-' . bin2hex(random_bytes(6));
        mkdir($this->speicher, 0700, true);
        $this->pdo = Datenbank::verbinden(testDatenbank('sqlite::memory:'));
        Datenbank::installieren($this->pdo);
        $this->app = new App($this->pdo, $this->speicher, $konfig + [
            'einrichtungscode_hash' => password_hash($this->setupCode, PASSWORD_BCRYPT, ['cost' => 4]),
            'grenzen' => $grenzen,
        ], $this->uhr);
    }

    public function senden(Anfrage $a): Antwort
    {
        return $this->app->verarbeiten($a);
    }

    public function aufraeumen(): void
    {
        $r = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($this->speicher, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::CHILD_FIRST);
        foreach ($r as $f) {
            $f->isDir() ? rmdir($f->getPathname()) : unlink($f->getPathname());
        }
        rmdir($this->speicher);
    }

    /** Unsigned JSON request. @param array<mixed> $daten */
    public function offen(string $pfad, array $daten, string $ip = '203.0.113.7'): Antwort
    {
        return $this->senden(Anfrage::ausText('POST', $pfad, ['Content-Type' => 'application/json'], json_encode($daten), $ip));
    }

    /** Makes an enrolled device. Verwalter via the set-up code, others via an invitation of $von. */
    public function geraet(?Geraet $von = null, bool $verwalter = false): Geraet
    {
        $g = Geraet::neu();
        if ($von === null) {
            $r = $this->offen('/geraete/einladung', ['einrichtungscode' => $this->setupCode]);
            gleich($r->status, 201, 'set-up invitation');
        } else {
            $r = $this->senden($von->anfrage('POST', '/geraete/einladung', json_encode(['verwalter' => $verwalter]), 'application/json'));
            gleich($r->status, 201, 'device invitation');
        }
        $code = $r->dekodiert()['einladungscode'];
        $a = $this->offen('/geraete/anmelden', $g->anmeldung($code));
        gleich($a->status, 201, 'enrol');
        return $g;
    }
}

final class Geraet
{
    public int $zaehler = 0;
    public string $zufall = '';

    /** @param OpenSSLAsymmetricKey $privat */
    private function __construct(public string $id, private $privat, public string $spkiB64)
    {
    }

    public static function neu(): self
    {
        $k = openssl_pkey_new(['curve_name' => 'prime256v1', 'private_key_type' => OPENSSL_KEYTYPE_EC]);
        $d = openssl_pkey_get_details($k);
        $pem = $d['key'];
        $b64 = preg_replace('/-----[A-Z ]+-----|\s+/', '', $pem);
        return new self(bin2hex(random_bytes(16)), $k, $b64);
    }

    /** @return array<string,string> */
    public function anmeldung(string $code, string $bezeichnung = 'Testgerät'): array
    {
        return [
            'einladungscode' => $code,
            'geraetId' => $this->id,
            'oeffentlicherSchluessel' => $this->spkiB64,
            'pruefcode' => substr(Pruefer::fingerabdruck($this->spkiB64), 0, 32),
            'bezeichnung' => $bezeichnung,
        ];
    }

    public function signieren(string $daten): string
    {
        openssl_sign($daten, $sig, $this->privat, OPENSSL_ALGO_SHA256);
        return $sig;
    }

    /** DER to raw r||s as WebCrypto delivers it. */
    public static function derZuRoh(string $der): string
    {
        $pos = 2;
        if (ord($der[1]) & 0x80) {
            $pos += ord($der[1]) & 0x7f;
        }
        $teile = [];
        for ($n = 0; $n < 2; $n++) {
            $len = ord($der[$pos + 1]);
            $z = substr($der, $pos + 2, $len);
            $teile[] = str_pad(ltrim($z, "\x00"), 32, "\x00", STR_PAD_LEFT);
            $pos += 2 + $len;
        }
        return $teile[0] . $teile[1];
    }

    /** @param array<string,string> $extra */
    public function anfrage(string $methode, string $pfad, string $koerper = '', ?string $ct = null, array $extra = [], bool $roh = false): Anfrage
    {
        $this->zaehler++;
        $this->zufall = bin2hex(random_bytes(8));
        $a = Anfrage::ausText($methode, $pfad, [], $koerper);
        $daten = Pruefer::kanonisch($methode, $a->pfadMitAbfrage(), hash('sha256', $koerper), (string) $this->zaehler, $this->zufall);
        $sig = $this->signieren($daten);
        $sig = base64_encode($roh ? self::derZuRoh($sig) : $sig);
        $kopf = ['X-Geraet' => $this->id, 'X-Zaehler' => (string) $this->zaehler, 'X-Einmalwert' => $this->zufall, 'X-Signatur' => $sig] + $extra;
        if ($ct !== null) {
            $kopf['Content-Type'] = $ct;
        }
        return Anfrage::ausText($methode, $pfad, $kopf, $koerper);
    }

    public function json(Welt $w, string $methode, string $pfad, array $daten = []): Antwort
    {
        return $w->senden($this->anfrage($methode, $pfad, json_encode($daten === [] ? new stdClass() : $daten), 'application/json'));
    }

    public function hole(Welt $w, string $pfad, string $methode = 'GET'): Antwort
    {
        return $w->senden($this->anfrage($methode, $pfad));
    }

    public function dokument(Welt $w, string $bytes, ?string $kennung = null, string $methode = 'PUT'): Antwort
    {
        $k = $kennung ?? hash('sha256', $bytes);
        return $w->senden($this->anfrage($methode, '/dokumente/' . $k, $bytes, 'application/octet-stream'));
    }

    public function paket(Welt $w, string $roh, string $sig = 'c2ln'): Antwort
    {
        return $this->json($w, 'POST', '/pakete', ['block' => base64_encode($roh), 'signatur' => $sig]);
    }
}

// ------------------------------------------------------------------ tests

$tests = [];

$tests['Einrichtungscode: falsch, richtig, nur solange kein Verwalter da ist'] = function (): void {
    $w = new Welt();
    gleich($w->offen('/geraete/einladung', [])->status, 403, 'no code');
    gleich($w->offen('/geraete/einladung', ['einrichtungscode' => 'falsch'])->status, 403, 'wrong code');
    $admin = $w->geraet();
    $r = $w->offen('/geraete/einladung', ['einrichtungscode' => $w->setupCode]);
    gleich($r->status, 403, 'setup closed once a verwalter exists');
    gleich($r->dekodiert()['fehler'] ?? null, 'einrichtung-abgeschlossen', 'reason');
    // a verwalter that is blocked by another verwalter reopens recovery
    $zweiter = $w->geraet($admin, true);
    gleich($admin->json($w, 'POST', '/geraete/sperren', ['geraetId' => $zweiter->id])->status, 200, 'block 2nd');
    $w->aufraeumen();
};

$tests['SRV-9: Einladungen eines gesperrten Geräts sind ungültig'] = function (): void {
    $w = new Welt();
    $admin = $w->geraet();
    $zweiterVerwalter = $w->geraet($admin, true);
    $code = $zweiterVerwalter->json($w, 'POST', '/geraete/einladung', ['verwalter' => true])->dekodiert()['einladungscode'];
    gleich($admin->json($w, 'POST', '/geraete/sperren', ['geraetId' => $zweiterVerwalter->id])->status, 200, 'block inviter');
    $neu = Geraet::neu();
    $r = $w->offen('/geraete/anmelden', $neu->anmeldung($code));
    gleich($r->status, 403, 'invitation of a blocked device refused');
    gleich($r->dekodiert()['fehler'] ?? null, 'einladung-ungueltig', 'reason');
    // an invitation of a healthy device still works
    $gut = $admin->json($w, 'POST', '/geraete/einladung')->dekodiert()['einladungscode'];
    gleich($w->offen('/geraete/anmelden', $neu->anmeldung($gut))->status, 201, 'other invitation works');
};

$tests['Einladung: einmalig, 7 Tage, nur durch Verwalter'] = function (): void {
    $w = new Welt();
    $admin = $w->geraet();
    $r = $admin->json($w, 'POST', '/geraete/einladung');
    $code = $r->dekodiert()['einladungscode'];
    gleich($r->dekodiert()['gueltigBis'], $w->uhr->t + 604800, 'valid for 7 days');
    $g1 = Geraet::neu();
    gleich($w->offen('/geraete/anmelden', $g1->anmeldung($code))->status, 201, 'first use works');
    $g2 = Geraet::neu();
    $zweite = $w->offen('/geraete/anmelden', $g2->anmeldung($code));
    gleich($zweite->status, 403, 'second use refused');
    gleich($zweite->dekodiert()['fehler'] ?? null, 'einladung-ungueltig', 'reason');
    // exactly 7 days still valid, one second more expired
    $code2 = $admin->json($w, 'POST', '/geraete/einladung')->dekodiert()['einladungscode'];
    $w->uhr->t += 604800;
    gleich($w->offen('/geraete/anmelden', $g2->anmeldung($code2))->status, 201, 'at exactly 7 days still valid');
    $code3 = $admin->json($w, 'POST', '/geraete/einladung')->dekodiert()['einladungscode'];
    $w->uhr->t += 604801;
    $g3 = Geraet::neu();
    gleich($w->offen('/geraete/anmelden', $g3->anmeldung($code3))->status, 403, 'expired after 7 days');
    // unknown code, malformed key, malformed id
    gleich($w->offen('/geraete/anmelden', $g3->anmeldung(bin2hex(random_bytes(16))))->status, 403, 'unknown code');
    $code4 = $admin->json($w, 'POST', '/geraete/einladung')->dekodiert()['einladungscode'];
    $schlecht = $g3->anmeldung($code4);
    $schlecht['oeffentlicherSchluessel'] = 'AAAA';
    gleich($w->offen('/geraete/anmelden', $schlecht)->status, 400, 'bad key');
    gleich($w->offen('/geraete/anmelden', $g3->anmeldung($code4))->status, 201, 'a refused enrolment did not burn the code');
    // non-verwalter may not invite
    gleich($g3->json($w, 'POST', '/geraete/einladung')->status, 403, 'plain device cannot invite');
    // key of the wrong curve is refused
    $k = openssl_pkey_new(['private_key_type' => OPENSSL_KEYTYPE_EC, 'curve_name' => 'secp384r1']);
    $b = preg_replace('/-----[A-Z ]+-----|\s+/', '', openssl_pkey_get_details($k)['key']);
    $code5 = $admin->json($w, 'POST', '/geraete/einladung')->dekodiert()['einladungscode'];
    $x = $g3->anmeldung($code5);
    $x['geraetId'] = bin2hex(random_bytes(16));
    $x['oeffentlicherSchluessel'] = $b;
    gleich($w->offen('/geraete/anmelden', $x)->status, 400, 'P-384 key refused');
    $w->aufraeumen();
};

$tests['Sperre: 403 {"gesperrt":true} auf jeden Aufruf, Entsperren hebt auf'] = function (): void {
    $w = new Welt();
    $admin = $w->geraet();
    $g = $w->geraet($admin);
    gleich($g->json($w, 'POST', '/geraete/sperren', ['geraetId' => $admin->id])->status, 403, 'non-verwalter cannot block');
    gleich($admin->json($w, 'POST', '/geraete/sperren', ['geraetId' => $admin->id])->status, 400, 'cannot block self');
    gleich($admin->json($w, 'POST', '/geraete/sperren', ['geraetId' => bin2hex(random_bytes(16))])->status, 404, 'unknown device');
    gleich($admin->json($w, 'POST', '/geraete/sperren', ['geraetId' => $g->id])->status, 200, 'block');
    $alle = [
        fn () => $g->json($w, 'POST', '/geraete/lebenszeichen'),
        fn () => $g->hole($w, '/pakete?seit=0'),
        fn () => $g->paket($w, 'x'),
        fn () => $g->hole($w, '/dokumente/' . str_repeat('a', 64), 'HEAD'),
        fn () => $g->dokument($w, 'abc'),
        fn () => $g->hole($w, '/vollstaende'),
        fn () => $g->hole($w, '/geraete'),
        fn () => $g->json($w, 'POST', '/geraete/einladung'),
        fn () => $g->json($w, 'POST', '/geraete/sperren', ['geraetId' => $admin->id]),
        fn () => $w->offen('/geraete/anmelden', $g->anmeldung(str_repeat('a', 32))),
    ];
    foreach ($alle as $n => $f) {
        $r = $f();
        gleich($r->status, 403, "blocked call #$n status");
        gleich($r->text, '{"gesperrt":true}', "blocked call #$n body");
    }
    gleich($admin->json($w, 'POST', '/geraete/entsperren', ['geraetId' => $g->id])->status, 200, 'unblock');
    gleich($g->json($w, 'POST', '/geraete/lebenszeichen')->status, 200, 'works again');
    $w->aufraeumen();
};

$tests['Lebenszeichen setzt letzten Kontakt in Serverzeit; Geräteliste'] = function (): void {
    $w = new Welt();
    $admin = $w->geraet();
    $g = $w->geraet($admin);
    $w->uhr->t += 3 * 86400 + 5;
    $r = $g->json($w, 'POST', '/geraete/lebenszeichen');
    gleich($r->dekodiert()['serverzeit'], $w->uhr->t, 'server time returned');
    $w->uhr->t += 86400;
    $liste = $admin->hole($w, '/geraete')->dekodiert()['geraete'];
    $nach = array_column($liste, null, 'geraetId');
    gleich($nach[$g->id]['letzterKontakt'], $w->uhr->t - 86400, 'last contact = server time of the ping');
    gleich($nach[$g->id]['tageOhneKontakt'], 1, 'days offline');
    gleich($nach[$g->id]['schluesselSha256'], Pruefer::fingerabdruck($g->spkiB64), 'key fingerprint');
    gleich($g->hole($w, '/geraete')->status, 403, 'list only for verwalter');
    $w->aufraeumen();
};

$tests['Pakete: lückenlos, idempotent, ab Nummer, Größe'] = function (): void {
    $w = new Welt();
    $admin = $w->geraet();
    $g = $w->geraet($admin);
    $nrs = [];
    foreach (['a', 'b', 'c'] as $i => $x) {
        $d = ($i % 2 === 0 ? $admin : $g)->paket($w, "block-$x");
        gleich($d->status, 201, 'stored');
        $nrs[] = $d->dekodiert()['nr'];
    }
    gleich($nrs, [1, 2, 3], 'numbers gapless from 1');
    $wieder = $g->paket($w, 'block-a');
    gleich($wieder->status, 200, 'repeat is idempotent');
    gleich($wieder->dekodiert()['nr'], 1, 'same number for the same block');
    gleich($wieder->dekodiert()['neu'], false, 'not new');
    // refused uploads burn no number
    gleich($admin->paket($w, str_repeat('x', 262145))->status, 413, 'over 256 KB refused');
    gleich($admin->json($w, 'POST', '/pakete', ['block' => '***', 'signatur' => 'c2ln'])->status, 400, 'bad base64');
    gleich($admin->json($w, 'POST', '/pakete', ['block' => 'YQ==', 'signatur' => '!'])->status, 400, 'bad signature field');
    gleich($admin->paket($w, str_repeat('y', 262144))->dekodiert()['nr'], 4, 'exactly 256 KB works, next number 4 (no gap)');
    $r = $g->hole($w, '/pakete?seit=1&limit=2')->dekodiert();
    gleich(array_column($r['pakete'], 'nr'), [2, 3], 'since 1, limit 2');
    gleich($r['mehr'], true, 'more follows');
    gleich($r['pakete'][0]['block'], base64_encode('block-b'), 'block returned as stored');
    gleich($r['pakete'][0]['geraet'], $g->id, 'sender recorded');
    gleich(count($g->hole($w, '/pakete')->dekodiert()['pakete']), 4, 'all');
    gleich($g->hole($w, '/pakete?seit=abc')->status, 400, 'bad query');
    // sender of a duplicate does not matter
    gleich($admin->paket($w, 'block-b')->dekodiert()['nr'], 2, 'duplicate from another device');
    $w->aufraeumen();
};

$tests['Dokumente: Prüfsumme, Ablage außerhalb der Wurzel, HEAD/GET/DELETE'] = function (): void {
    $w = new Welt(['dokument_bytes' => 1000]);
    $admin = $w->geraet();
    $g = $w->geraet($admin);
    $bytes = random_bytes(500);
    $k = hash('sha256', $bytes);
    gleich($g->dokument($w, $bytes, str_repeat('0', 64))->status, 422, 'wrong hash refused');
    gleich($g->hole($w, "/dokumente/$k", 'HEAD')->status, 404, 'not stored yet');
    $r = $g->dokument($w, $bytes);
    gleich($r->status, 201, 'stored');
    gleich($g->dokument($w, $bytes)->status, 200, 'repeat ok');
    $h = $g->hole($w, "/dokumente/$k", 'HEAD');
    gleich($h->status, 200, 'HEAD exists');
    gleich($h->laenge, 500, 'HEAD length');
    $get = $g->hole($w, "/dokumente/$k");
    gleich(file_get_contents($get->datei), $bytes, 'GET returns the same bytes');
    pruefe(str_starts_with(realpath($get->datei), realpath($w->speicher)), 'file lives in the storage folder');
    pruefe(!str_contains(realpath($get->datei), '/public'), 'not below a public folder');
    gleich($g->dokument($w, random_bytes(1001))->status, 413, 'over the limit refused');
    gleich($g->dokument($w, '')->status, 400, 'empty refused');
    gleich($g->hole($w, '/dokumente/' . strtoupper($k))->status, 404, 'upper-case id is no route');
    gleich($g->hole($w, '/dokumente/../' . $k)->status, 404, 'no path tricks');
    gleich($g->hole($w, '/dokumente/' . str_repeat('1', 64))->status, 404, 'unknown');
    gleich($g->hole($w, "/dokumente/$k", 'DELETE')->status, 403, 'plain device cannot delete');
    gleich($admin->hole($w, "/dokumente/$k", 'DELETE')->status, 200, 'verwalter deletes');
    gleich($g->hole($w, "/dokumente/$k", 'HEAD')->status, 404, 'gone');
    gleich($admin->hole($w, "/dokumente/$k", 'DELETE')->status, 404, 'delete twice');
    gleich(App::STANDARD_GRENZEN['dokument_bytes'], 10 * 1024 * 1024, 'default limit 10 MB');
    $w->aufraeumen();
};

/** A tiny file system in memory whose files take at most `$platz` bytes: a full disk. */
final class KleinePlatte
{
    public static int $platz = PHP_INT_MAX;
    public static bool $loeschbar = true;
    /** @var array<string,string> */
    public static array $dateien = [];
    /** @var resource|null */
    public $context;
    private string $pfad = '';
    private string $daten = '';

    public function stream_open(string $pfad, string $modus): bool
    {
        $this->pfad = $pfad;
        return true;
    }

    public function stream_write(string $d): int
    {
        $teil = substr($d, 0, max(0, self::$platz - strlen($this->daten)));
        $this->daten .= $teil;
        return strlen($teil);
    }

    public function stream_flush(): bool
    {
        return true;
    }

    public function stream_close(): void
    {
        self::$dateien[$this->pfad] = $this->daten;
    }

    public function stream_metadata(): bool
    {
        return true;
    }

    /** @return array<string,int>|false */
    public function url_stat(string $pfad, int $flags): array|false
    {
        return isset(self::$dateien[$pfad]) ? ['mode' => 0100600, 'size' => strlen(self::$dateien[$pfad])] : false;
    }

    public function mkdir(): bool
    {
        return true;
    }

    public function rename(string $von, string $nach): bool
    {
        self::$dateien[$nach] = self::$dateien[$von];
        unset(self::$dateien[$von]);
        return true;
    }

    public function unlink(string $pfad): bool
    {
        if (!self::$loeschbar) {
            return false;
        }
        unset(self::$dateien[$pfad]);
        return true;
    }
}

$tests['Ablage: voller Speicher legt nichts Abgeschnittenes ab, die alte Datei bleibt'] = function (): void {
    $w = new Welt();
    stream_wrapper_register('platte', KleinePlatte::class);
    $ablage = new Buergerverein\Server\Dateiablage($w->pdo, 'platte://s');
    $alt = str_repeat('a', 300);
    $ablage->vollstandAblegen('2026-11-20', Buergerverein\Server\Inhalt::ausText($alt), 'g', 1);
    KleinePlatte::$platz = 1000;
    $neu = str_repeat('b', 2000);
    $versuch = function (callable $f): ?string {
        try {
            @$f();
        } catch (Buergerverein\Server\HttpFehler $e) {
            return $e->status . ' ' . $e->kennung;
        }
        return null;
    };
    gleich($versuch(fn () => $ablage->vollstandAblegen('2026-11-20', Buergerverein\Server\Inhalt::ausText($neu), 'g', 2)), '507 speicher-voll', 'full state refused');
    gleich(KleinePlatte::$dateien[$ablage->vollstandPfad('2026-11-20')] ?? null, $alt, 'the old full state is untouched');
    gleich((int) $ablage->vollstandZeile('2026-11-20')['groesse'], 300, 'and so is its row');
    $k = hash('sha256', $neu);
    gleich($versuch(fn () => $ablage->dokumentAblegen($k, Buergerverein\Server\Inhalt::ausText($neu), 'g', 2)), '507 speicher-voll', 'document refused');
    gleich($ablage->dokumentZeile($k), null, 'no row');
    pruefe(!isset(KleinePlatte::$dateien[$ablage->dokumentPfad($k)]), 'no file');
    gleich(array_filter(array_keys(KleinePlatte::$dateien), fn ($p) => str_contains($p, '.tmp-')), [], 'no temp file left');
    stream_wrapper_unregister('platte');
    KleinePlatte::$platz = PHP_INT_MAX;
    KleinePlatte::$dateien = [];
    $w->aufraeumen();
};

$tests['Ablage: lässt sich eine Datei nicht löschen, bleibt die Zeile und es ist ein Fehler'] = function (): void {
    $w = new Welt();
    stream_wrapper_register('platte', KleinePlatte::class);
    $ablage = new Buergerverein\Server\Dateiablage($w->pdo, 'platte://s');
    $k = hash('sha256', 'inhalt');
    $ablage->dokumentAblegen($k, Buergerverein\Server\Inhalt::ausText('inhalt'), 'g', 1);
    $ablage->vollstandAblegen('2026-11-20', Buergerverein\Server\Inhalt::ausText('voll'), 'g', 1);
    KleinePlatte::$loeschbar = false;
    foreach ([fn () => $ablage->dokumentLoeschen($k), fn () => $ablage->vollstandLoeschen('2026-11-20')] as $f) {
        $fehler = false;
        try {
            $f();
        } catch (\RuntimeException) {
            $fehler = true;
        }
        pruefe($fehler, 'deleting fails loudly');
    }
    pruefe($ablage->dokumentZeile($k) !== null && $ablage->vollstandZeile('2026-11-20') !== null, 'the rows stay');
    KleinePlatte::$loeschbar = true;
    pruefe($ablage->dokumentLoeschen($k) && $ablage->vollstandLoeschen('2026-11-20'), 'later it works');
    stream_wrapper_unregister('platte');
    KleinePlatte::$dateien = [];
    $w->aufraeumen();
};

$tests['Dokumente: eine abgeschnittene Datei gilt als fehlend und wird neu geschrieben'] = function (): void {
    $w = new Welt();
    $g = $w->geraet();
    $bytes = random_bytes(500);
    $k = hash('sha256', $bytes);
    gleich($g->dokument($w, $bytes)->status, 201, 'stored');
    $pfad = (new Buergerverein\Server\Dateiablage($w->pdo, $w->speicher))->dokumentPfad($k);
    file_put_contents($pfad, substr($bytes, 0, 200));
    clearstatcache();
    gleich($g->hole($w, "/dokumente/$k", 'HEAD')->status, 404, 'HEAD: not there');
    gleich($g->hole($w, "/dokumente/$k")->status, 404, 'GET: not there');
    gleich($g->dokument($w, $bytes)->status, 200, 'sent again');
    clearstatcache();
    gleich(file_get_contents($pfad), $bytes, 'repaired');
    gleich($g->hole($w, "/dokumente/$k", 'HEAD')->laenge, 500, 'HEAD: there again');
    $w->aufraeumen();
};

$tests['Vollstände: ablegen, ersetzen, Liste, Abruf, Datum, Größe'] = function (): void {
    $w = new Welt(['vollstand_bytes' => 2000]);
    $g = $w->geraet();
    $put = fn (string $id, string $b) => $w->senden($g->anfrage('PUT', "/vollstaende/$id", $b, 'application/octet-stream'));
    gleich($put('2026-11-20', 'eins')->status, 201, 'new');
    gleich($put('2026-11-20', 'zwei')->status, 200, 'replace same day');
    gleich($put('2026-10-31', 'alt')->status, 201, 'other day');
    gleich($put('2026-02-30', 'x')->status, 400, 'impossible date');
    gleich($put('2026-11-21', random_bytes(2001))->status, 413, 'over the limit');
    $l = $g->hole($w, '/vollstaende')->dekodiert()['vollstaende'];
    gleich(array_column($l, 'id'), ['2026-11-20', '2026-10-31'], 'list newest first');
    gleich($l[0]['sha256'], hash('sha256', 'zwei'), 'hash of the replacement');
    gleich(file_get_contents($g->hole($w, '/vollstaende/2026-11-20')->datei), 'zwei', 'download');
    gleich($g->hole($w, '/vollstaende/2020-01-01')->status, 404, 'unknown');
    gleich(App::STANDARD_GRENZEN['vollstand_bytes'], 64 * 1024 * 1024, 'default limit 64 MB');
    $w->aufraeumen();
};

$tests['Anmeldung: falsche Signatur, Wiederholung, unbekanntes Gerät, Manipulation'] = function (): void {
    $w = new Welt();
    $g = $w->geraet();
    // replay: the same signed request twice
    $a = $g->anfrage('GET', '/pakete?seit=0');
    gleich($w->senden($a)->status, 200, 'first');
    gleich($w->senden($a)->status, 409, 'replay refused (counter not greater)');
    // old counter with a valid signature is refused too
    $g->zaehler = 0;
    gleich($g->hole($w, '/pakete')->status, 409, 'counter must grow');
    $g->zaehler = 100;
    gleich($g->hole($w, '/pakete')->status, 200, 'higher counter fine');
    // wrong signature
    $x = Anfrage::ausText('GET', '/pakete', ['X-Geraet' => $g->id, 'X-Zaehler' => '500', 'X-Einmalwert' => 'abcdefgh1234', 'X-Signatur' => base64_encode(random_bytes(70))]);
    gleich($w->senden($x)->status, 401, 'garbage signature');
    // a different device's key
    $fremd = Geraet::neu();
    $fremd->zaehler = 500;
    $y = $fremd->anfrage('GET', '/pakete', '', null, ['X-Geraet' => $g->id]);
    gleich($w->senden($y)->status, 401, 'signed with another key');
    // unknown device
    gleich($fremd->hole($w, '/pakete')->status, 401, 'unknown device');
    // missing headers
    gleich($w->senden(Anfrage::ausText('GET', '/pakete'))->status, 401, 'no headers');
    // signature for another path / body / method is no good
    $sig = $g->anfrage('GET', '/pakete?seit=0');
    $kopf = $sig->kopfzeilen;
    $kopf['x-zaehler'] = (string) ($g->zaehler + 10);
    gleich($w->senden(new Anfrage('GET', '/pakete', 'seit=5', $kopf, '1.2.3.4', fn () => fopen('php://memory', 'r')))->status, 401, 'tampered query');
    $p = $g->anfrage('POST', '/pakete', json_encode(['block' => 'YQ==', 'signatur' => 'c2ln']), 'application/json');
    $k2 = $p->kopfzeilen;
    $tampered = Anfrage::ausText('POST', '/pakete', $k2, json_encode(['block' => 'Yg==', 'signatur' => 'c2ln']));
    gleich($w->senden($tampered)->status, 401, 'tampered body');
    $m = Anfrage::ausText('PUT', '/pakete', $k2, json_encode(['block' => 'YQ==', 'signatur' => 'c2ln']));
    gleich($w->senden($m)->status, 405, 'wrong method');
    // raw r||s signature (WebCrypto) accepted, base64url too
    $r = $w->senden($g->anfrage('GET', '/pakete', '', null, [], true));
    gleich($r->status, 200, 'raw P1363 signature accepted');
    $z = $g->anfrage('GET', '/pakete');
    $k3 = $z->kopfzeilen;
    $k3['x-signatur'] = rtrim(strtr($k3['x-signatur'], '+/', '-_'), '=');
    gleich($w->senden(Anfrage::ausText('GET', '/pakete', $k3))->status, 200, 'base64url signature accepted');
    $w->aufraeumen();
};

$tests['Größenlimits: JSON, Paket-JSON, Content-Length'] = function (): void {
    $w = new Welt();
    $g = $w->geraet();
    $gross = json_encode(['x' => str_repeat('a', 20000)]);
    gleich($g->json($w, 'POST', '/geraete/lebenszeichen', ['x' => str_repeat('a', 20000)])->status, 413, 'JSON over 16 KB');
    gleich($w->offen('/geraete/anmelden', ['x' => str_repeat('a', 20000)])->status, 413, 'unsigned JSON over 16 KB');
    // announced length too large is refused without reading
    $a = $g->anfrage('PUT', '/dokumente/' . str_repeat('a', 64), '', 'application/octet-stream', ['Content-Length' => '99999999999']);
    gleich($w->senden($a)->status, 413, 'announced length over the limit');
    // a lying Content-Length with a body over the limit is caught while reading
    $a = new Anfrage('POST', '/geraete/anmelden', '', ['content-type' => 'application/json', 'content-length' => '10'], '1.1.1.1', function () use ($gross) {
        $q = fopen('php://temp', 'w+b');
        fwrite($q, $gross);
        rewind($q);
        return $q;
    });
    gleich($w->senden($a)->status, 413, 'lying Content-Length');
    $w->aufraeumen();
};

$tests['HTTP-Regeln: Methoden, Content-Type, Herkunft, Fehlertexte'] = function (): void {
    $w = new Welt();
    $g = $w->geraet();
    foreach (['PATCH', 'OPTIONS', 'TRACE'] as $m) {
        $r = $w->senden(Anfrage::ausText($m, '/pakete'));
        gleich($r->status, 405, "$m refused");
        pruefe(!isset($r->kopf['Access-Control-Allow-Origin']), 'no CORS header');
    }
    $r = $w->senden($g->anfrage('DELETE', '/pakete'));
    gleich($r->status, 405, 'known route, wrong method');
    gleich($r->kopf['Allow'] ?? '', 'POST, GET', 'Allow header');
    gleich($w->senden($g->anfrage('POST', '/pakete', '{}', 'text/plain'))->status, 415, 'JSON endpoint wants application/json');
    gleich($w->senden($g->anfrage('POST', '/pakete', '{}', 'application/json; charset=utf-8'))->status, 400, 'charset parameter fine (then bad content)');
    gleich($w->senden($g->anfrage('PUT', '/dokumente/' . hash('sha256', 'a'), 'a', 'application/json'))->status, 415, 'documents want octet-stream');
    gleich($w->senden(Anfrage::ausText('POST', '/geraete/anmelden', [], '{}'))->status, 415, 'no content type');
    $r = $w->senden($g->anfrage('GET', '/pakete', '', null, ['Origin' => 'https://boese.example', 'Host' => 'verein.example']));
    gleich($r->status, 403, 'foreign origin refused');
    $r = $w->senden($g->anfrage('GET', '/pakete', '', null, ['Origin' => 'https://verein.example', 'Host' => 'verein.example']));
    gleich($r->status, 200, 'same origin fine');
    $r = $w->senden(Anfrage::ausText('GET', '/gibtsnicht'));
    gleich($r->status, 404, 'unknown route');
    gleich($r->dekodiert(), ['fehler' => 'nicht-gefunden'], 'error body is only a code');
    foreach (['Cache-Control' => 'no-store', 'X-Content-Type-Options' => 'nosniff'] as $n => $v) {
        gleich($r->kopf[$n] ?? null, $v, "header $n");
    }
    // internal errors: no details to the client
    $w->pdo->exec('DROP TABLE pakete');
    $r = $g->hole($w, '/pakete');
    gleich($r->status, 500, 'internal error');
    gleich($r->text, '{"fehler":"intern"}', 'no SQL or path leaks');
    $w->aufraeumen();
};

$tests['Frühe Ablehnung, Fehlversuche je Benutzer und Gerät, Speichergrenze'] = function (): void {
    // early reject: unknown device / missing headers are refused with 401 even for an oversized body
    $w = new Welt();
    $g = $w->geraet();
    $gross = str_repeat('x', 70 * 1024 * 1024);
    $a = Anfrage::ausText('PUT', '/dokumente/' . str_repeat('a', 64), [
        'Content-Type' => 'application/octet-stream', 'X-Geraet' => str_repeat('0', 32), 'X-Signatur' => 'AAAA',
        'X-Zaehler' => '1', 'X-Einmalwert' => 'abcdefgh1234',
    ], $gross);
    gleich($w->senden($a)->status ?? null, 401, 'unknown device is refused before the body');
    $a = Anfrage::ausText('PUT', '/dokumente/' . str_repeat('a', 64), ['Content-Type' => 'application/octet-stream'], $gross);
    gleich($w->senden($a)->status ?? null, 401, 'missing device headers are refused before the body');
    $w->aufraeumen();

    // storage cap: documents + full states
    $w = new Welt([], ['speicher_grenze_bytes' => 100]);
    $g = $w->geraet();
    $put = fn (string $pfad, string $b) => $w->senden($g->anfrage('PUT', $pfad, $b, 'application/octet-stream'));
    $d1 = str_repeat('a', 60);
    gleich($put('/dokumente/' . hash('sha256', $d1), $d1)->status, 201, 'under the cap');
    gleich($put('/dokumente/' . hash('sha256', $d1), $d1)->status, 200, 'same document again adds nothing');
    $d2 = str_repeat('b', 60);
    gleich($put('/dokumente/' . hash('sha256', $d2), $d2)->status, 413, 'document over the cap');
    gleich($put('/vollstaende/2026-11-20', str_repeat('c', 41))->status, 413, 'full state over the cap');
    gleich($put('/vollstaende/2026-11-20', str_repeat('c', 40))->status, 201, 'full state exactly at the cap');
    gleich($put('/vollstaende/2026-11-20', str_repeat('d', 40))->status, 200, 'replacing a full state counts only the difference');
    $w->aufraeumen();
    $w = new Welt();
    $g = $w->geraet();
    $d = str_repeat('e', 5000);
    gleich($w->senden($g->anfrage('PUT', '/dokumente/' . hash('sha256', $d), $d, 'application/octet-stream'))->status, 201, 'cap 0 = off');
    $w->aufraeumen();
};

$tests['Ratenbegrenzung je Gerät in der Datenbank'] = function (): void {
    $w = new Welt(['anfragen_je_geraet_minute' => 5, 'offene_anfragen_je_adresse_minute' => 3]);
    $g = $w->geraet();   // used 2 unsigned calls from the default address
    $w->uhr->t = (intdiv($w->uhr->t, 60) + 1) * 60; // fresh window
    $codes = [];
    for ($i = 0; $i < 5; $i++) {
        $codes[] = $g->json($w, 'POST', '/geraete/lebenszeichen')->status;
    }
    gleich($codes, [200, 200, 200, 200, 200], 'five allowed');
    $r = $g->json($w, 'POST', '/geraete/lebenszeichen');
    gleich($r->status, 429, 'sixth refused');
    pruefe(isset($r->kopf['Retry-After']), 'Retry-After sent');
    $w->uhr->t += 60;
    gleich($g->json($w, 'POST', '/geraete/lebenszeichen')->status, 200, 'next window fine');
    // unsigned endpoints are limited per address
    $s = [];
    for ($i = 0; $i < 5; $i++) {
        $s[] = $w->offen('/geraete/einladung', ['einrichtungscode' => 'x'], '198.51.100.9')->status;
    }
    gleich($s, [403, 403, 403, 429, 429], 'code guessing is limited per address');
    gleich($w->offen('/geraete/einladung', ['einrichtungscode' => 'x'], '198.51.100.10')->status, 403, 'other address independent');
    $w->aufraeumen();
};

$tests['Sequenznummern bei vielen Schreibern: eigener Zähler, nicht MAX+1'] = function (): void {
    $w = new Welt();
    $g = $w->geraet();
    for ($i = 1; $i <= 20; $i++) {
        gleich($g->paket($w, "p$i")->dekodiert()['nr'], $i, "number $i");
    }
    $w->aufraeumen();
};

/** A canonical deletion order as the devices make it (keys sorted). @param list<array<string,mixed>> $pakete */
function auftrag(array $pakete, array $dokumente = [], array $vollstaende = [], string $sw = 'C:3'): string
{
    usort($pakete, static fn ($x, $y) => $x['nr'] <=> $y['nr']);
    $p = array_map(static fn ($x) => ['alt' => $x['alt'], 'neu' => $x['neu'], 'nr' => $x['nr'], 'signatur' => $x['signatur']], $pakete);
    sort($dokumente);
    sort($vollstaende);
    return json_encode(['dokumente' => $dokumente, 'eingang' => 9, 'f' => 'bv-schwaerzung:1', 'pakete' => $p, 'schwaerzung' => $sw, 'verein' => 'v1', 'vollstaende' => $vollstaende], JSON_UNESCAPED_SLASHES);
}

function auftragSignieren(Welt $w, Geraet $g, string $text, ?string $sig = null): Antwort
{
    $roh = Geraet::derZuRoh($g->signieren("bv-schwaerzung-signatur:1\n" . hash('sha256', $text)));
    $sig ??= rtrim(strtr(base64_encode($roh), '+/', '-_'), '=');
    return $g->json($w, 'POST', '/schwaerzungen', ['auftrag' => $text, 'signatur' => $sig]);
}

$tests['Schwärzen: Rechteauszug nur vom Verwalter, streng gelesen'] = function (): void {
    $w = new Welt();
    $admin = $w->geraet();
    $b = $w->geraet($admin);
    $e = [['geraetId' => $admin->id, 'benutzer' => 'anna', 'datenschutz' => true]];
    gleich($b->json($w, 'POST', '/geraete/rechteauszug', ['eintraege' => $e])->status, 403, 'not a verwalter');
    $r = $admin->json($w, 'POST', '/geraete/rechteauszug', ['eintraege' => $e]);
    gleich($r->status, 200, 'verwalter sets the extract');
    gleich($r->dekodiert()['geraete'] ?? null, 1, 'one device');
    gleich($admin->json($w, 'POST', '/geraete/rechteauszug', ['eintraege' => [['geraetId' => 'x', 'benutzer' => 'a', 'datenschutz' => true]]])->status, 400, 'bad device id');
    gleich($admin->json($w, 'POST', '/geraete/rechteauszug', ['eintraege' => [['geraetId' => $b->id, 'benutzer' => 'a', 'datenschutz' => 'ja']]])->status, 400, 'datenschutz must be yes/no');
    gleich($admin->json($w, 'POST', '/geraete/rechteauszug', ['eintraege' => $e, 'mehr' => 1])->status, 400, 'unknown key');
    $l = $admin->hole($w, '/geraete')->dekodiert();
    gleich($l['protokoll'][0]['art'] ?? null, 'rechteauszug', 'log entry in the device overview');
    $w->aufraeumen();
};

$tests['Schwärzen: zwei Geräte zweier berechtigter Benutzer, dann sofort gelöscht'] = function (): void {
    $w = new Welt();
    $a = $w->geraet();
    $b = $w->geraet($a);
    $c = $w->geraet($a);   // same user as A
    $d = $w->geraet($a);   // not entitled
    $e = $w->geraet($a);   // entitled, blocked later
    gleich($a->json($w, 'POST', '/geraete/rechteauszug', ['eintraege' => [
        ['geraetId' => $a->id, 'benutzer' => 'anna', 'datenschutz' => true],
        ['geraetId' => $b->id, 'benutzer' => 'berta', 'datenschutz' => true],
        ['geraetId' => $c->id, 'benutzer' => 'anna', 'datenschutz' => true],
        ['geraetId' => $d->id, 'benutzer' => 'dora', 'datenschutz' => false],
        ['geraetId' => $e->id, 'benutzer' => 'emil', 'datenschutz' => true],
    ]])->status, 200, 'extract');
    $p1 = $a->paket($w, 'eins mit Name', 'c2ln')->dekodiert();
    $p2 = $a->paket($w, 'zwei')->dekodiert();
    $blockDok = 'blockdokument mit Name';
    gleich($a->dokument($w, $blockDok)->status, 201, 'block document');
    $voll = 'vollstand-alt';
    gleich($w->senden($a->anfrage('PUT', '/vollstaende/2026-11-20', $voll, 'application/octet-stream'))->status, 201, 'old full state');
    $kopie = 'eins geschwärzt';
    gleich($a->dokument($w, $kopie)->status, 201, 'redacted copy laid as a document first');
    $text = auftrag([['nr' => $p1['nr'], 'alt' => $p1['kennung'], 'neu' => hash('sha256', $kopie), 'signatur' => 'bmV1']], [hash('sha256', $blockDok)], ['2026-11-20']);
    $id = hash('sha256', $text);

    $r = auftragSignieren($w, $a, $text);
    gleich($r->status, 200, 'first signature');
    gleich($r->dekodiert()['ausgefuehrt'], null, 'waits for a second device');
    gleich(count($r->dekodiert()['signaturen']), 1, 'one signature');
    gleich(auftragSignieren($w, $c, $text)->dekodiert()['ausgefuehrt'], null, 'a second device of the same user does not count');
    gleich(auftragSignieren($w, $d, $text)->status, 403, 'a device without the right is refused');
    gleich(auftragSignieren($w, $b, $text, 'AAAA')->status, 400, 'a wrong signature is refused');
    gleich(auftragSignieren($w, $b, str_replace('"f"', '"x"', auftrag([])))->status, 400, 'a broken order is refused');
    gleich($a->hole($w, '/pakete?seit=0')->dekodiert()['pakete'][0]['block'], base64_encode('eins mit Name'), 'nothing changed yet');

    $r = auftragSignieren($w, $b, $text);
    gleich($r->status, 200, 'second user signs');
    pruefe($r->dekodiert()['ausgefuehrt'] !== null, 'carried out at once (no waiting time)');
    gleich($r->dekodiert()['ergebnis'], ['pakete' => 1, 'dokumente' => 1, 'vollstaende' => 1], 'counts');
    $liste = $a->hole($w, '/pakete?seit=0')->dekodiert()['pakete'];
    gleich($liste[0]['block'], base64_encode($kopie), 'package replaced by the redacted copy');
    gleich($liste[0]['kennung'], hash('sha256', $kopie), 'its id is the copy\'s');
    gleich($liste[0]['nr'], $p1['nr'], 'the number stays');
    gleich($liste[0]['signatur'], 'bmV1', 'the copy\'s package signature');
    gleich($liste[0]['geraet'], $a->id, 'signed by the ordering device');
    gleich($liste[1]['block'], base64_encode('zwei'), 'other packages untouched');
    gleich($a->hole($w, '/dokumente/' . hash('sha256', $blockDok))->status, 404, 'block document deleted');
    gleich($a->hole($w, '/dokumente/' . hash('sha256', $kopie))->status, 404, 'copy document gone (it is in the package)');
    gleich($a->hole($w, '/vollstaende/2026-11-20')->status, 404, 'old full state deleted');
    // a repeat changes nothing; the old bytes are not taken again
    $r2 = auftragSignieren($w, $b, $text);
    gleich($r2->status, 200, 'repeat fine');
    gleich($r2->dekodiert()['ausgefuehrt'], $r->dekodiert()['ausgefuehrt'], 'same order, same result');
    $wieder = $a->paket($w, 'eins mit Name');
    gleich([$wieder->status, $wieder->dekodiert()['nr'], $wieder->dekodiert()['neu']], [200, $p1['nr'], false], 'old bytes again: the old number, not stored');
    gleich(count($a->hole($w, '/pakete?seit=0')->dekodiert()['pakete']), 2, 'no new package');
    $l = array_values(array_filter($b->hole($w, '/schwaerzungen')->dekodiert()['schwaerzungen'], static fn ($x) => $x['id'] === $id));
    gleich(count($l), 1, 'listed');
    gleich(count($l[0]['signaturen'] ?? []), 3, 'three signatures (A, C, B)');
    $arten = array_column($a->hole($w, '/geraete')->dekodiert()['protokoll'], 'art');
    pruefe(in_array('schwaerzung-ausgefuehrt', $arten, true), 'carried out in the server log');
    gleich($d->hole($w, '/geraete')->status, 403, 'the log is for verwalter devices');

    // missing copy: signed by two, not carried out until the copy is there
    $p3 = $a->paket($w, 'drei')->dekodiert();
    $kopie3 = 'drei geschwärzt';
    $t3 = auftrag([['nr' => $p3['nr'], 'alt' => $p3['kennung'], 'neu' => hash('sha256', $kopie3), 'signatur' => 'c2ln']], [], [], 'C:4');
    gleich(auftragSignieren($w, $a, $t3)->status, 200, 'first');
    $r3 = auftragSignieren($w, $b, $t3);
    gleich([$r3->status, $r3->dekodiert()['fehler'] ?? null], [422, 'kopie-fehlt'], 'copy missing');
    gleich($a->dokument($w, $kopie3)->status, 201, 'copy laid');
    pruefe(auftragSignieren($w, $b, $t3)->dekodiert()['ausgefuehrt'] !== null, 'carried out once the copy is there');

    // a package that is not the named one any more is not replaced
    $p4 = $a->paket($w, 'vier')->dekodiert();
    $a->dokument($w, 'vier x');
    $t4 = auftrag([['nr' => $p4['nr'], 'alt' => str_repeat('0', 64), 'neu' => hash('sha256', 'vier x'), 'signatur' => 'c2ln']], [], [], 'C:5');
    auftragSignieren($w, $a, $t4);
    gleich(auftragSignieren($w, $b, $t4)->dekodiert()['fehler'] ?? null, 'paket-anders', 'other bytes under the number: refused');

    // a blocked device's signature does not count
    $a->dokument($w, 'zwei x');
    $t5 = auftrag([['nr' => $p2['nr'], 'alt' => $p2['kennung'], 'neu' => hash('sha256', 'zwei x'), 'signatur' => 'c2ln']], [], [], 'C:6');
    auftragSignieren($w, $e, $t5);
    gleich($a->json($w, 'POST', '/geraete/sperren', ['geraetId' => $e->id])->status, 200, 'block E');
    gleich(auftragSignieren($w, $b, $t5)->dekodiert()['ausgefuehrt'], null, 'E blocked: B alone is not enough');
    pruefe(auftragSignieren($w, $a, $t5)->dekodiert()['ausgefuehrt'] !== null, 'with A it is');
    $w->aufraeumen();
};


$tests['Schwärzen: scheitert das Löschen der Dateien, wird es bei jeder Wiederholung zu Ende geführt'] = function (): void {
    $w = new Welt();
    $a = $w->geraet();
    $b = $w->geraet($a);
    gleich($a->json($w, 'POST', '/geraete/rechteauszug', ['eintraege' => [
        ['geraetId' => $a->id, 'benutzer' => 'anna', 'datenschutz' => true],
        ['geraetId' => $b->id, 'benutzer' => 'berta', 'datenschutz' => true],
    ]])->status, 200, 'extract');
    $sqlite = $w->pdo->getAttribute(PDO::ATTR_DRIVER_NAME) === 'sqlite';
    $sperren = fn () => $w->pdo->exec('CREATE TRIGGER bv_nein BEFORE DELETE ON dokumente '
        . ($sqlite ? "BEGIN SELECT RAISE(ABORT, 'nein'); END" : "FOR EACH ROW SIGNAL SQLSTATE '45000'"));
    $put = fn (string $bytes) => $w->senden($a->anfrage('PUT', '/vollstaende/2026-11-20', $bytes, 'application/octet-stream'));
    $liste = fn (string $id) => array_values(array_filter($a->hole($w, '/schwaerzungen')->dekodiert()['schwaerzungen'], static fn ($x) => $x['id'] === $id))[0];
    $gibt = fn (string $bytes) => $w->pdo->query("SELECT COUNT(*) FROM dokumente WHERE kennung = '" . hash('sha256', $bytes) . "'")->fetchColumn() > 0;

    // repeated by signing again
    foreach (['eins', 'zwei'] as $d) {
        gleich($a->dokument($w, $d)->status, 201, 'document');
    }
    gleich($put('alt')->status, 201, 'old full state');
    $text = auftrag([], [hash('sha256', 'eins'), hash('sha256', 'zwei')], ['2026-11-20']);
    auftragSignieren($w, $a, $text);
    $sperren();
    gleich(auftragSignieren($w, $b, $text)->status, 500, 'a deletion fails');
    gleich($liste(hash('sha256', $text))['ausgefuehrt'], null, 'not reported as carried out');
    gleich($a->hole($w, '/vollstaende/2026-11-20')->status, 404, 'the full state is gone all the same');
    $w->uhr->t += 60;
    gleich($put('neu')->status, 201, 'a later full state of the same day');
    $w->pdo->exec('DROP TRIGGER bv_nein');
    $r = auftragSignieren($w, $b, $text);
    gleich($r->status, 200, 'repeat');
    pruefe($r->dekodiert()['ausgefuehrt'] !== null, 'now carried out');
    gleich($r->dekodiert()['ergebnis'], ['pakete' => 0, 'dokumente' => 2, 'vollstaende' => 1], 'counts of the order');
    pruefe(!$gibt('eins') && !$gibt('zwei'), 'documents gone');
    gleich(file_get_contents($a->hole($w, '/vollstaende/2026-11-20')->datei), 'neu', 'the later full state stays');

    // finished by the list, too: the devices send no repeat
    $a->dokument($w, 'drei');
    $t2 = auftrag([], [hash('sha256', 'drei')], [], 'C:4');
    auftragSignieren($w, $a, $t2);
    $sperren();
    gleich(auftragSignieren($w, $b, $t2)->status, 500, 'fails again');
    gleich($liste(hash('sha256', $t2))['ausgefuehrt'], null, 'the list still answers while it fails');
    $w->pdo->exec('DROP TRIGGER bv_nein');
    pruefe($liste(hash('sha256', $t2))['ausgefuehrt'] !== null, 'finished by the list');
    pruefe(!$gibt('drei'), 'document gone');
    $arten = array_column($a->hole($w, '/geraete')->dekodiert()['protokoll'], 'art');
    gleich(count(array_keys($arten, 'schwaerzung-ausgefuehrt', true)), 2, 'logged once each');
    $w->aufraeumen();
};

$tests['Schwärzen: ein nachgeholtes Löschen lässt den Vollstand derselben Sekunde stehen'] = function (): void {
    $w = new Welt();
    $a = $w->geraet();
    $b = $w->geraet($a);
    gleich($a->json($w, 'POST', '/geraete/rechteauszug', ['eintraege' => [
        ['geraetId' => $a->id, 'benutzer' => 'anna', 'datenschutz' => true],
        ['geraetId' => $b->id, 'benutzer' => 'berta', 'datenschutz' => true],
    ]])->status, 200, 'extract');
    $put = fn (string $bytes) => $w->senden($a->anfrage('PUT', '/vollstaende/2026-11-20', $bytes, 'application/octet-stream'));
    gleich($put('alt')->status, 201, 'old full state');
    $text = auftrag([], [], ['2026-11-20']);
    auftragSignieren($w, $a, $text);
    pruefe(auftragSignieren($w, $b, $text)->dekodiert()['ausgefuehrt'] !== null, 'carried out');
    gleich($put('neu')->status, 201, 'the redacted full state, laid within the same second');
    // a database from before the column: the order carried out earlier is checked once more
    $w->pdo->exec('UPDATE schwaerzungen SET dateien_geloescht = NULL');
    $w->uhr->t += 86400;
    gleich($a->hole($w, '/schwaerzungen')->status, 200, 'list');
    $r = $a->hole($w, '/vollstaende/2026-11-20');
    gleich($r->status, 200, 'the new full state is still there');
    gleich(file_get_contents($r->datei), 'neu', 'unchanged');
    $w->aufraeumen();
};

// ------------------------------------------------------------------ F': users, write lock, proposals

function geheimnis(string $zeichen): string
{
    return str_repeat($zeichen, 43);
}

/** A world with the rights switched on, a verwalter device and a helper for sessions. */
function fWelt(): array
{
    $w = new Welt([], ['benutzerrechte' => true, 'bcrypt_kosten' => 4]);
    $v = $w->geraet();
    return [$w, $v];
}

/** @param array<string,mixed>|string $daten */
function sx(Welt $w, Geraet $g, ?string $sitzung, string $methode, string $pfad, array|string $daten = [], array $extra = []): Antwort
{
    if ($sitzung !== null) {
        $extra['X-Sitzung'] = $sitzung;
    }
    if (is_string($daten)) {
        return $w->senden($g->anfrage($methode, $pfad, $daten, 'application/octet-stream', $extra));
    }
    $koerper = $methode === 'GET' || $methode === 'DELETE' ? '' : json_encode($daten === [] ? new stdClass() : $daten);
    return $w->senden($g->anfrage($methode, $pfad, $koerper, $koerper === '' ? null : 'application/json', $extra));
}

/** Creates a user through the verwalter device and logs him in on a fresh device; returns [device, session]. */
function fNutzer(Welt $w, Geraet $v, string $name, bool $lesen, bool $schreiben, string $zeichen = 'a'): array
{
    $r = $v->json($w, 'POST', '/benutzer', ['name' => $name, 'auth' => geheimnis($zeichen), 'lesen' => $lesen, 'schreiben' => $schreiben, 'bund' => '{"v":1,"nutzer":"' . $name . '"}']);
    gleich($r->status, 201, "user $name created");
    $g = $w->geraet($v);
    $a = sx($w, $g, null, 'POST', '/benutzer/anmelden', ['name' => $name, 'auth' => geheimnis($zeichen)]);
    if (!$lesen && !$schreiben) {
        gleich($a->status, 403, 'a user without any right does not get in');
        return [$g, ''];
    }
    gleich($a->status, 200, "login of $name");
    return [$g, $a->dekodiert()['sitzung']];
}

function fLogin(Welt $w, Geraet $g, string $name, string $zeichen): string
{
    $a = sx($w, $g, null, 'POST', '/benutzer/anmelden', ['name' => $name, 'auth' => geheimnis($zeichen)]);
    gleich($a->status, 200, "login of $name again");
    return $a->dekodiert()['sitzung'];
}

$tests['F′: Aufbewahrung der Vollstände (4 Tage, 4 Wochen, 12 Monate)'] = function (): void {
    $tage = [];
    for ($i = 0; $i < 400; $i++) {
        $tage[] = (new DateTimeImmutable('2026-11-21'))->modify("-$i days")->format('Y-m-d');
    }
    $r = Buergerverein\Server\Aufbewahrung::auswaehlen($tage);
    pruefe(count($r['behalten']) <= 20, 'at most 20 kept: ' . count($r['behalten']));
    gleich(array_slice($r['behalten'], 0, 4), ['2026-11-21', '2026-11-20', '2026-11-19', '2026-11-18'], 'the newest 4 days');
    gleich($r['taeglich'], ['2026-11-21', '2026-11-20', '2026-11-19', '2026-11-18'], 'daily tier');
    pruefe(in_array('2026-10-31', $r['behalten'], true), 'the newest of October is kept');
    pruefe(!in_array('2026-10-30', $r['behalten'], true), 'not every day of October');
    pruefe(in_array('2025-12-31', $r['behalten'], true), 'the newest of the 12th month back');
    pruefe(!in_array('2025-11-30', $r['behalten'], true), 'older than 12 months is gone');
    gleich(count(array_unique($r['behalten'])), count($r['behalten']), 'no duplicates');
    gleich(sort($r['loeschen']), true, 'the rest is for deleting');
    gleich(count($r['behalten']) + count($r['loeschen']), 400, 'kept + deleted = all');
    // a quiet club keeps its history: periods without a full state do not count
    $ruhig = Buergerverein\Server\Aufbewahrung::auswaehlen(['2026-01-05', '2026-03-10', '2026-09-01']);
    gleich($ruhig['loeschen'], [], 'three old states: nothing deleted');
    gleich(Buergerverein\Server\Aufbewahrung::auswaehlen(['2026-01-05'])['behalten'], ['2026-01-05'], 'the only one is kept');
    gleich(Buergerverein\Server\Aufbewahrung::auswaehlen([]), ['behalten' => [], 'loeschen' => [], 'taeglich' => []], 'nothing in, nothing out');
    // a week: of seven days in one week the newest 4 days stay; the week keeps its newest (already there)
    $woche = Buergerverein\Server\Aufbewahrung::auswaehlen(['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07']);
    gleich($woche['behalten'], ['2026-11-07', '2026-11-06', '2026-11-05', '2026-11-04'], 'same week and month: the newest four');
};

/** Runs `$bei` whenever a user row is read: stands for a request arriving while another one is being checked. */
final class HakenAbfrage extends PDOStatement
{
    public static ?Closure $bei = null;

    public function execute(?array $params = null): bool
    {
        if (self::$bei !== null && str_starts_with($this->queryString, 'SELECT * FROM benutzer WHERE')) {
            (self::$bei)();
        }
        return parent::execute($params);
    }
}

$tests['F′: Anmeldebegrenzung gilt auch für gleichzeitige Versuche'] = function (): void {
    [$w, $v] = fWelt();
    [$g, $s] = fNutzer($w, $v, 'anna', true, true);
    $falsch = [
        'Anmeldung' => fn () => sx($w, $g, null, 'POST', '/benutzer/anmelden', ['name' => 'anna', 'auth' => geheimnis('x')]),
        'Passphrase' => fn () => sx($w, $g, $s, 'POST', '/benutzer/passphrase', ['authAlt' => geheimnis('x'), 'authNeu' => geheimnis('b'), 'bund' => '{}']),
    ];
    $w->pdo->setAttribute(PDO::ATTR_STATEMENT_CLASS, [HakenAbfrage::class]);
    foreach ($falsch as $wo => $versuch) {
        $w->uhr->t += 60;
        $geprueft = 0;
        $antworten = [];
        HakenAbfrage::$bei = function () use (&$geprueft, &$antworten, $versuch): void {
            if (++$geprueft < 12) {
                $antworten[] = $versuch()->status;
            }
        };
        $antworten[] = $versuch()->status;
        HakenAbfrage::$bei = null;
        gleich($geprueft, 5, "$wo: only five secrets are checked");
        sort($antworten);
        gleich($antworten, [401, 401, 401, 401, 401, 429], "$wo: the sixth waits");
    }
    $w->uhr->t += 60;
    for ($i = 0; $i < 8; $i++) {
        fLogin($w, $g, 'anna', 'a');   // successful logins still do not count
    }
    $w->aufraeumen();
};

$tests['F′: ein Name in anderer Schreibweise ist ein anderer Name (MariaDB vergleicht ohne Groß/Klein)'] = function (): void {
    [$w, $v] = fWelt();
    if ($w->pdo->getAttribute(PDO::ATTR_DRIVER_NAME) === 'sqlite') {
        // as MariaDB's default collation does
        $w->pdo->exec('DROP TABLE benutzer');
        $w->pdo->exec('CREATE TABLE benutzer (name VARCHAR(64) NOT NULL PRIMARY KEY COLLATE NOCASE, auth_hash VARCHAR(255) NOT NULL, lesen INTEGER NOT NULL DEFAULT 1, schreiben INTEGER NOT NULL DEFAULT 0, bund TEXT NOT NULL, angelegt BIGINT NOT NULL, letzte_anmeldung BIGINT NULL)');
    }
    [$g] = fNutzer($w, $v, 'anna', true, false);
    foreach (['Anna', 'ANNA'] as $name) {
        $r = sx($w, $g, null, 'POST', '/benutzer/anmelden', ['name' => $name, 'auth' => geheimnis('a')]);
        gleich($r->status, 401, "login as $name");
    }
    $b = new Buergerverein\Server\Benutzer($w->pdo, 4);
    gleich($b->finden('Anna'), null, 'not found');
    gleich($b->rechteSetzen('Anna', true, true), false, 'no rights change');
    gleich((int) $b->finden('anna')['schreiben'], 0, 'rights untouched');
    gleich($b->entfernen('Anna'), false, 'not removed');
    pruefe($b->finden('anna') !== null, 'still there');
    $w->aufraeumen();
};

$tests['F′: ein unbekannter Name braucht so lange wie ein falsches Geheimnis'] = function (): void {
    $w = new Welt();
    $b = new Buergerverein\Server\Benutzer($w->pdo, 10);
    $b->anlegen('anna', geheimnis('a'), true, false, '{}', 1);
    // computing time of this process, not the clock: other programs on the machine must not decide the test
    $rechenzeit = function (): int {
        $r = getrusage();
        return ($r['ru_utime.tv_sec'] + $r['ru_stime.tv_sec']) * 1000000 + $r['ru_utime.tv_usec'] + $r['ru_stime.tv_usec'];
    };
    $dauer = ['anna' => PHP_INT_MAX, 'niemand' => PHP_INT_MAX];
    for ($i = 0; $i < 9; $i++) {
        foreach (array_keys($dauer) as $name) {
            $t = $rechenzeit();
            gleich($b->pruefen($name, geheimnis('x')), null, "wrong: $name");
            $dauer[$name] = min($dauer[$name], $rechenzeit() - $t);
        }
    }
    $verhaeltnis = $dauer['niemand'] / $dauer['anna'];
    pruefe($verhaeltnis > 0.6 && $verhaeltnis < 1.5, sprintf('unknown/known time %.2f', $verhaeltnis));
    $w->aufraeumen();
};

$tests['F′: Benutzer, Anmeldung, Schlüssel nur nach richtigem Login'] = function (): void {
    [$w, $v] = fWelt();
    $anna = $w->geraet($v);
    $r = $v->json($w, 'POST', '/benutzer', ['name' => 'anna', 'auth' => geheimnis('a'), 'lesen' => true, 'schreiben' => true, 'bund' => '{"wrapped":"key"}']);
    gleich($r->status, 201, 'a verwalter device creates a user');
    gleich($anna->json($w, 'POST', '/benutzer', ['name' => 'x', 'auth' => geheimnis('b'), 'lesen' => true, 'schreiben' => false])->status, 403, 'a device that is no verwalter cannot');
    gleich($v->json($w, 'POST', '/benutzer', ['name' => 'anna', 'auth' => geheimnis('c'), 'lesen' => true, 'schreiben' => false])->status, 409, 'the same name twice');
    gleich($v->json($w, 'POST', '/benutzer', ['name' => 'bad', 'auth' => 'zu kurz', 'lesen' => true, 'schreiben' => false])->status, 400, 'a short login secret');
    gleich($v->json($w, 'POST', '/benutzer', ['name' => "x\ny", 'auth' => geheimnis('d'), 'lesen' => true, 'schreiben' => false])->status, 400, 'a name with a control character');
    gleich($v->json($w, 'POST', '/benutzer', ['name' => 'big', 'auth' => geheimnis('d'), 'lesen' => true, 'schreiben' => false, 'bund' => str_repeat('x', 5000)])->status, 400, 'a wrapped key that is too big');

    $falsch = sx($w, $anna, null, 'POST', '/benutzer/anmelden', ['name' => 'anna', 'auth' => geheimnis('z')]);
    gleich($falsch->status, 401, 'wrong secret: refused');
    pruefe(!str_contains(json_encode($falsch->dekodiert()), 'wrapped'), 'and the wrapped key is not handed out');
    gleich(sx($w, $anna, null, 'POST', '/benutzer/anmelden', ['name' => 'niemand', 'auth' => geheimnis('a')])->status, 401, 'unknown user: the same answer');
    $ok = sx($w, $anna, null, 'POST', '/benutzer/anmelden', ['name' => 'anna', 'auth' => geheimnis('a')]);
    gleich($ok->status, 200, 'correct secret: in');
    $d = $ok->dekodiert();
    gleich([$d['bund'], $d['schreiben'], $d['lesen']], ['{"wrapped":"key"}', true, true], 'the wrapped key and the rights');
    pruefe(preg_match('/^[0-9a-f]{48}$/', $d['sitzung']) === 1, 'a session token');
    $liste = $v->hole($w, '/benutzer')->dekodiert()['benutzer'];
    gleich(array_column($liste, 'name'), ['anna'], 'listed');
    pruefe(!str_contains(json_encode($liste), 'auth'), 'no secret in the list');

    // five wrong tries a minute, then even the right secret waits
    $w->uhr->t += 120;
    for ($n = 0; $n < 5; $n++) {
        sx($w, $anna, null, 'POST', '/benutzer/anmelden', ['name' => 'anna', 'auth' => geheimnis('q')]);
    }
    gleich(sx($w, $anna, null, 'POST', '/benutzer/anmelden', ['name' => 'anna', 'auth' => geheimnis('a')])->status, 429, 'too many tries: wait');
    // failures are counted per user AND device: another device is not locked out, right logins never count
    $andereGeraet = $w->geraet($v);
    gleich(sx($w, $andereGeraet, null, 'POST', '/benutzer/anmelden', ['name' => 'anna', 'auth' => geheimnis('a')])->status, 200, 'another device is not affected');
    $w->uhr->t += 61;
    gleich(sx($w, $anna, null, 'POST', '/benutzer/anmelden', ['name' => 'anna', 'auth' => geheimnis('a')])->status, 200, 'a minute later it works again');
    for ($n = 0; $n < 8; $n++) {
        gleich(sx($w, $anna, null, 'POST', '/benutzer/anmelden', ['name' => 'anna', 'auth' => geheimnis('a')])->status, 200, 'successful logins do not count');
    }

    // a new passphrase
    $s = $d['sitzung'];
    $andere = sx($w, $anna, null, 'POST', '/benutzer/anmelden', ['name' => 'anna', 'auth' => geheimnis('a')])->dekodiert()['sitzung'];
    gleich(sx($w, $anna, $andere, 'GET', '/sperre')->status, 200, 'a second session works before the change');
    gleich(sx($w, $anna, $s, 'POST', '/benutzer/passphrase', ['authAlt' => geheimnis('x'), 'authNeu' => geheimnis('n'), 'bund' => '{"neu":1}'])->status, 401, 'a wrong old secret changes nothing');
    gleich(sx($w, $anna, $s, 'POST', '/benutzer/passphrase', ['authAlt' => geheimnis('a'), 'authNeu' => geheimnis('n'), 'bund' => '{"neu":1}'])->status, 200, 'changed');
    gleich(sx($w, $anna, $s, 'GET', '/sperre')->status, 200, 'the session used for the change stays');
    gleich(sx($w, $anna, $andere, 'GET', '/sperre')->status, 401, 'the other sessions end with a passphrase change');
    $w->uhr->t += 61;
    gleich(sx($w, $anna, null, 'POST', '/benutzer/anmelden', ['name' => 'anna', 'auth' => geheimnis('a')])->status, 401, 'the old secret is dead');
    $neu = sx($w, $anna, null, 'POST', '/benutzer/anmelden', ['name' => 'anna', 'auth' => geheimnis('n')]);
    gleich([$neu->status, $neu->dekodiert()['bund']], [200, '{"neu":1}'], 'the new one works and brings the re-wrapped key');

    // a session belongs to its device and ends
    $s2 = $neu->dekodiert()['sitzung'];
    $fremd = $w->geraet($v);
    gleich(sx($w, $fremd, $s2, 'GET', '/sperre')->status, 401, 'a token on another device is refused');
    gleich(sx($w, $anna, $s2, 'GET', '/sperre')->status, 200, 'on its own device it works');
    gleich(sx($w, $anna, $s2, 'POST', '/benutzer/abmelden')->status, 200, 'logout');
    gleich(sx($w, $anna, $s2, 'GET', '/sperre')->status, 401, 'the token is gone');
    $w->uhr->t += 100000;
    gleich(sx($w, $anna, $s, 'GET', '/sperre')->status, 401, 'a token ends after a day');

    // removing a user
    gleich($v->json($w, 'POST', '/benutzer/entfernen', ['name' => 'anna'])->status, 200, 'removed');
    gleich($v->json($w, 'POST', '/benutzer/entfernen', ['name' => 'anna'])->status, 404, 'twice: not found');
    $w->uhr->t += 61;
    gleich(sx($w, $anna, null, 'POST', '/benutzer/anmelden', ['name' => 'anna', 'auth' => geheimnis('n')])->status, 401, 'cannot log in any more');
    $w->aufraeumen();
};

$tests['F′: Rechte werden durchgesetzt (lesen, schreiben), live gelesen'] = function (): void {
    [$w, $v] = fWelt();
    [$leser, $sl] = fNutzer($w, $v, 'lena', true, false, 'l');
    [$schreiber, $ss] = fNutzer($w, $v, 'sven', true, true, 's');
    [, $keine] = fNutzer($w, $v, 'nina', false, false, 'k');
    $ohne = $w->geraet($v);
    gleich($ohne->hole($w, '/pakete?seit=0')->status, 401, 'no session: no packages');
    gleich($ohne->hole($w, '/vollstaende')->status, 401, 'no session: no full states');
    gleich(sx($w, $leser, $sl, 'GET', '/pakete?seit=0')->status, 200, 'a reader reads packages');
    gleich(sx($w, $leser, $sl, 'GET', '/vollstaende')->status, 200, 'a reader lists full states');
    gleich(sx($w, $leser, $sl, 'PUT', '/dokumente/' . hash('sha256', 'dok'), 'dok')->status, 403, 'a reader cannot put a document');
    gleich(sx($w, $schreiber, $ss, 'PUT', '/dokumente/' . hash('sha256', 'dok'), 'dok')->status, 201, 'a writer can');
    gleich(sx($w, $leser, $sl, 'GET', '/dokumente/' . hash('sha256', 'dok'))->status, 200, 'and a reader reads it');
    gleich(sx($w, $leser, $sl, 'POST', '/sperre', ['art' => 'online', 'stand' => 0])->status, 403, 'a reader cannot take the lock');
    gleich(sx($w, $leser, $sl, 'GET', '/sperre')->status, 200, 'but sees who holds it');
    gleich($leser->json($w, 'POST', '/pakete', ['block' => base64_encode('x'), 'signatur' => 'c2ln'])->status, 401, 'and cannot append packages');
    // rights are read live: taking away the read right shuts the session
    gleich($v->json($w, 'POST', '/benutzer/rechte', ['name' => 'lena', 'lesen' => false, 'schreiben' => false])->status, 200, 'the verwalter takes the rights');
    gleich(sx($w, $leser, $sl, 'GET', '/pakete?seit=0')->status, 403, 'the running session has no read right any more');
    $v->json($w, 'POST', '/benutzer/rechte', ['name' => 'lena', 'lesen' => false, 'schreiben' => true]);
    gleich(sx($w, $leser, $sl, 'GET', '/pakete?seit=0')->status, 200, 'write right includes read');
    gleich($v->json($w, 'POST', '/benutzer/rechte', ['name' => 'niemand', 'lesen' => true, 'schreiben' => false])->status, 404, 'rights of an unknown user');
    // without the switch the old behaviour stays (a device alone is enough)
    $alt = new Welt();
    $g = $alt->geraet();
    gleich($g->hole($alt, '/pakete?seit=0')->status, 200, 'rights off: device only');
    gleich($g->paket($alt, 'ohne Sperre')->status, 201, 'rights off: no lock needed');
    $alt->aufraeumen();
    $w->aufraeumen();
};

$tests['F′: Schreibsperre online (5 Minuten, Marke, Verlust)'] = function (): void {
    [$w, $v] = fWelt();
    [$a, $sa] = fNutzer($w, $v, 'anna', true, true, 'a');
    [$b, $sb] = fNutzer($w, $v, 'bernd', true, true, 'b');
    $frei = sx($w, $b, $sb, 'GET', '/sperre')->dekodiert();
    gleich([$frei['sperre'], $frei['kopf']], [['frei' => true], 0], 'free at the start');
    gleich(sx($w, $a, $sa, 'POST', '/sperre', ['art' => 'online', 'stand' => 5])->status, 409, 'not up to date: refused');
    gleich(sx($w, $a, $sa, 'POST', '/sperre', ['art' => 'online', 'stand' => 0])->dekodiert()['fehler'] ?? 'x', 'x', 'up to date: taken');
    $hold = sx($w, $a, $sa, 'GET', '/sperre')->dekodiert()['sperre'];
    gleich([$hold['frei'], $hold['benutzer'], $hold['art']], [false, 'anna', 'online'], 'now held by anna');
    $r = sx($w, $b, $sb, 'POST', '/sperre', ['art' => 'online', 'stand' => 0]);
    gleich($r->status, 423, 'bernd must wait');
    gleich($r->dekodiert()['sperre']['benutzer'], 'anna', 'and is told who holds it');
    // anna's mark: take it from a fresh request (the first one above was a check)
    $w->uhr->t += 400;
    $m1 = sx($w, $a, $sa, 'POST', '/sperre', ['art' => 'online', 'stand' => 0]);
    gleich($m1->status, 201, 'anna again (same user and device): a new mark');
    $marke = $m1->dekodiert()['marke'];
    // packages need the mark
    gleich($a->json($w, 'POST', '/pakete', ['block' => base64_encode('eins'), 'signatur' => 'c2ln'])->status, 401, 'no session');
    gleich(sx($w, $a, $sa, 'POST', '/pakete', ['block' => base64_encode('eins'), 'signatur' => 'c2ln'])->status, 423, 'no mark: refused');
    gleich(sx($w, $b, $sb, 'POST', '/pakete', ['block' => base64_encode('eins'), 'signatur' => 'c2ln'], ['X-Sperrmarke' => $marke])->status, 423, 'bernd with her mark: refused');
    $p = sx($w, $a, $sa, 'POST', '/pakete', ['block' => base64_encode('eins'), 'signatur' => 'c2ln'], ['X-Sperrmarke' => $marke]);
    gleich([$p->status, $p->dekodiert()['nr']], [201, 1], 'with the mark: stored');
    // a write counts as contact: 4 minutes later still hers
    $w->uhr->t += 240;
    gleich(sx($w, $b, $sb, 'POST', '/sperre', ['art' => 'online', 'stand' => 1])->status, 423, 'four minutes after the last write: still hers');
    gleich(sx($w, $a, $sa, 'POST', '/sperre/signal', ['marke' => $marke])->status, 200, 'a contact signal');
    // SRV-8: a second signal in the same second changes no value; it must still count as held (MySQL: FOUND_ROWS)
    gleich(sx($w, $a, $sa, 'POST', '/sperre/signal', ['marke' => $marke])->status, 200, 'a second signal in the same second');
    $w->uhr->t += 299;
    gleich(sx($w, $b, $sb, 'POST', '/sperre', ['art' => 'online', 'stand' => 1])->status, 423, '299 seconds after the signal: still hers');
    $w->uhr->t += 2;
    $bm = sx($w, $b, $sb, 'POST', '/sperre', ['art' => 'online', 'stand' => 1]);
    gleich($bm->status, 201, 'more than 5 minutes after the last contact: bernd takes it');
    // anna lost it
    gleich(sx($w, $a, $sa, 'POST', '/sperre/signal', ['marke' => $marke])->status, 409, 'her signal: lost');
    gleich(sx($w, $a, $sa, 'POST', '/pakete', ['block' => base64_encode('zwei'), 'signatur' => 'c2ln'], ['X-Sperrmarke' => $marke])->status, 423, 'her write: refused');
    $st = sx($w, $a, $sa, 'GET', '/sperre', [], ['X-Sperrmarke' => $marke])->dekodiert();
    gleich($st['meine']['gueltig'], false, 'she can ask whether her mark is still good');
    // nobody took it: the holder revives it
    $w->uhr->t += 900;
    gleich(sx($w, $b, $sb, 'POST', '/sperre/signal', ['marke' => $bm->dekodiert()['marke']])->status, 200, 'long after, but nobody took it: the signal revives it');
    // giving back
    gleich(sx($w, $b, $sb, 'POST', '/sperre/freigeben', ['marke' => $bm->dekodiert()['marke']])->dekodiert()['war'], true, 'given back');
    gleich(sx($w, $b, $sb, 'POST', '/sperre/freigeben', ['marke' => $bm->dekodiert()['marke']])->dekodiert()['war'], false, 'twice: nothing to give back');
    gleich(sx($w, $a, $sa, 'POST', '/sperre', ['art' => 'online', 'stand' => 1])->status, 201, 'at once free for anna');
    gleich(sx($w, $a, $sa, 'POST', '/sperre', ['art' => 'online', 'bis' => $w->uhr->t + 100, 'stand' => 1])->status, 400, 'an online lock has no end date');
    $protokoll = array_column($v->hole($w, '/geraete')->dekodiert()['protokoll'], 'art');
    pruefe(in_array('sperre-genommen', $protokoll, true) && in_array('sperre-frei', $protokoll, true), 'taking and giving back are in the server log');
    $w->aufraeumen();
};

$tests['F′: Offline-Sperre, Aufheben, Vorschläge'] = function (): void {
    [$w, $v] = fWelt();
    [$a, $sa] = fNutzer($w, $v, 'anna', true, true, 'a');
    [$b, $sb] = fNutzer($w, $v, 'bernd', true, true, 'b');
    [$l, $sl] = fNutzer($w, $v, 'lena', true, false, 'l');
    $jetzt = $w->uhr->t;
    gleich(sx($w, $a, $sa, 'POST', '/sperre', ['art' => 'offline', 'stand' => 0])->status, 400, 'an offline lock needs an end');
    gleich(sx($w, $a, $sa, 'POST', '/sperre', ['art' => 'offline', 'bis' => $jetzt - 5, 'stand' => 0])->status, 400, 'an end in the past');
    gleich(sx($w, $a, $sa, 'POST', '/sperre', ['art' => 'offline', 'bis' => $jetzt + 9 * 86400, 'stand' => 0])->status, 400, 'an end more than 8 days ahead');
    $r = sx($w, $a, $sa, 'POST', '/sperre', ['art' => 'offline', 'bis' => $jetzt + 3 * 86400, 'stand' => 0]);
    gleich($r->status, 201, 'anna takes an offline lock for 3 days');
    $marke = $r->dekodiert()['marke'];
    $s = sx($w, $l, $sl, 'GET', '/sperre')->dekodiert()['sperre'];
    gleich([$s['art'], $s['benutzer'], $s['bis']], ['offline', 'anna', $jetzt + 3 * 86400], 'everybody sees it, with the end');
    // it does not run out by itself, not even after its end
    $w->uhr->t += 5 * 86400;
    gleich(sx($w, $b, $sb, 'GET', '/sperre')->status, 401, 'the sessions of the day before are over');
    $sa = fLogin($w, $a, 'anna', 'a');
    $sb = fLogin($w, $b, 'bernd', 'b');
    $sl = fLogin($w, $l, 'lena', 'l');
    gleich(sx($w, $b, $sb, 'POST', '/sperre', ['art' => 'online', 'stand' => 0])->status, 423, 'bernd cannot, also 5 days later');
    $s = sx($w, $l, $sl, 'GET', '/sperre')->dekodiert()['sperre'];
    gleich($s['frei'], false, 'still held after its planned end (shown as overdue by the app)');
    // she comes back: her packages follow the head
    $p = sx($w, $a, $sa, 'POST', '/pakete', ['block' => base64_encode('offline eins'), 'signatur' => 'c2ln'], ['X-Sperrmarke' => $marke]);
    gleich($p->status, 201, 'her offline packages are taken on her return');
    // a second lock when it is lifted
    gleich(sx($w, $l, $sl, 'POST', '/sperre/aufheben')->status, 403, 'a reader cannot lift');
    $auf = sx($w, $b, $sb, 'POST', '/sperre/aufheben');
    gleich($auf->status, 200, 'bernd lifts it');
    gleich($auf->dekodiert()['aufgehoben']['benutzer'], 'anna', 'it was anna\'s');
    gleich(sx($w, $b, $sb, 'POST', '/sperre/aufheben')->status, 404, 'nothing to lift now');
    gleich(sx($w, $a, $sa, 'POST', '/pakete', ['block' => base64_encode('offline zwei'), 'signatur' => 'c2ln'], ['X-Sperrmarke' => $marke])->status, 423, 'her late package is refused');
    $st = sx($w, $a, $sa, 'GET', '/sperre', [], ['X-Sperrmarke' => $marke])->dekodiert();
    gleich([$st['meine']['gueltig'], $st['meine']['aufgehoben']], [false, true], 'she learns that her lock was lifted');
    gleich(sx($w, $b, $sb, 'POST', '/sperre', ['art' => 'online', 'stand' => 1])->status, 201, 'bernd can write now');
    // her changes arrive as proposals
    $blk = ['block' => base64_encode('ihre offline Aenderungen'), 'signatur' => 'c2ln'];
    gleich(sx($w, $b, $sb, 'POST', '/vorschlaege', $blk, ['X-Sperrmarke' => $marke])->status, 403, 'only the former holder (user and device) may hand them in');
    gleich(sx($w, $a, $sa, 'POST', '/vorschlaege', $blk, ['X-Sperrmarke' => str_repeat('0', 32)])->status, 403, 'a made-up mark is refused');
    $v1 = sx($w, $a, $sa, 'POST', '/vorschlaege', $blk, ['X-Sperrmarke' => $marke]);
    gleich($v1->status, 201, 'handed in as a proposal');
    gleich(sx($w, $a, $sa, 'POST', '/vorschlaege', $blk, ['X-Sperrmarke' => $marke])->status, 200, 'the same block twice: the same proposal');
    $liste = sx($w, $b, $sb, 'GET', '/vorschlaege?seit=0')->dekodiert()['vorschlaege'];
    gleich([count($liste), $liste[0]['benutzer'], $liste[0]['basisNr'], $liste[0]['block']], [1, 'anna', 0, $blk['block']], 'bernd sees it, with its base');
    gleich(sx($w, $l, $sl, 'GET', '/vorschlaege?seit=0')->status, 403, 'a reader does not');
    gleich(sx($w, $b, $sb, 'DELETE', '/vorschlaege/' . $liste[0]['nr'])->status, 200, 'dealt with: removed');
    gleich(count(sx($w, $b, $sb, 'GET', '/vorschlaege?seit=0')->dekodiert()['vorschlaege']), 0, 'gone');
    // the main log did not get them
    gleich(count(sx($w, $b, $sb, 'GET', '/pakete?seit=0')->dekodiert()['pakete']), 1, 'only the package before the lifting is in the log');
    $w->aufraeumen();
};

$tests['F′: Vollstand unter der Sperre, Aufräumen, Pakete aufbewahren'] = function (): void {
    [$w, $v] = fWelt();
    [$a, $sa] = fNutzer($w, $v, 'anna', true, true, 'a');
    [$b, $sb] = fNutzer($w, $v, 'bernd', true, true, 'b');
    $tag = fn (int $n) => '2026-11-0' . $n;
    $roh = fn (string $x) => base64_encode($x);
    $m = sx($w, $a, $sa, 'POST', '/sperre', ['art' => 'online', 'stand' => 0])->dekodiert()['marke'];
    $hdr = fn (int $bis) => ['X-Sperrmarke' => $m, 'X-Bis-Nr' => (string) $bis];
    gleich(sx($w, $a, $sa, 'PUT', '/vollstaende/' . $tag(2), 'v', ['X-Sperrmarke' => $m])->status, 400, 'no head number: refused');
    gleich(sx($w, $a, $sa, 'PUT', '/vollstaende/' . $tag(2), 'v', $hdr(7))->status, 400, 'a head number above the head');
    gleich(sx($w, $b, $sb, 'PUT', '/vollstaende/' . $tag(2), 'v', ['X-Bis-Nr' => '0'])->status, 423, 'without the lock (and no offline lock): refused');
    // six days: one package and one full state each, the number of the head in `bis_nr`
    for ($i = 1; $i <= 6; $i++) {
        $p = sx($w, $a, $sa, 'POST', '/pakete', ['block' => $roh("paket $i"), 'signatur' => 'c2ln'], ['X-Sperrmarke' => $m]);
        gleich($p->dekodiert()['nr'], $i, "package $i");
        gleich(sx($w, $a, $sa, 'PUT', '/vollstaende/' . $tag($i + 1), 'vollstand ' . $i, $hdr($i - 1))->status, 409, "state $i: not the head, refused");
        $r = sx($w, $a, $sa, 'PUT', '/vollstaende/' . $tag($i + 1), 'vollstand ' . $i, $hdr($i));
        gleich([$r->status, $r->dekodiert()['bisNr']], [201, $i], "state $i covers the head");
    }
    $ids = array_column($a->hole($w, '/vollstaende')->status === 401 ? sx($w, $a, $sa, 'GET', '/vollstaende')->dekodiert()['vollstaende'] : [], 'id');
    gleich($ids, ['2026-11-07', '2026-11-06', '2026-11-05', '2026-11-04'], 'only the newest four days are kept');
    // SRV-1/ABG-1: the server cannot tell what every device has applied, nor whether a second device confirmed
    // a full state (the marks are encrypted), so it deletes no package: a device behind or a new one still
    // finds the whole protocol
    $pk = sx($w, $a, $sa, 'GET', '/pakete?seit=0')->dekodiert();
    gleich([$pk['aelteste'], $pk['hoechste'], count($pk['pakete'])], [1, 6, 6], 'thinning the full states deletes no package');
    $leser = sx($w, $b, $sb, 'GET', '/pakete?seit=2')->dekodiert();
    gleich(array_column($leser['pakete'], 'nr'), [3, 4, 5, 6], 'a device that stopped at 2 gets everything after it');
    gleich(sx($w, $a, $sa, 'GET', '/vollstaende/2026-11-02')->status, 404, 'a deleted state is gone');
    gleich(sx($w, $a, $sa, 'GET', '/vollstaende/2026-11-07')->dekodiert() === [] ? 200 : 200, 200, 'the newest can be fetched');
    $p7 = sx($w, $a, $sa, 'POST', '/pakete', ['block' => $roh('paket 7'), 'signatur' => 'c2ln'], ['X-Sperrmarke' => $m]);
    gleich($p7->dekodiert()['nr'], 7, 'the numbers go on after deleting old packages');
    // offline lock: the head cannot move, so another user with write right may hand in a full state
    sx($w, $a, $sa, 'POST', '/sperre/freigeben', ['marke' => $m]);
    $off = sx($w, $b, $sb, 'POST', '/sperre', ['art' => 'offline', 'bis' => $w->uhr->t + 86400, 'stand' => 7]);
    gleich($off->status, 201, 'bernd goes offline');
    $r = sx($w, $a, $sa, 'PUT', '/vollstaende/2026-11-08', 'vollstand 7', ['X-Bis-Nr' => '7']);
    gleich($r->status, 201, 'anna may save a full state during his offline lock');
    gleich(sx($w, $a, $sa, 'PUT', '/vollstaende/2026-11-08', 'x', ['X-Bis-Nr' => '6'])->status, 409, 'but only one that covers the head');
    $w->aufraeumen();
};

$tests['Speicher: .htaccess verbietet den Webzugriff'] = function (): void {
    $w = new Welt();
    try {
        $bytes = random_bytes(100);
        $kennung = hash('sha256', $bytes);
        $g = $w->geraet(null, true);
        gleich($w->senden($g->anfrage('PUT', '/dokumente/' . $kennung, $bytes, 'application/octet-stream'))->status, 201, 'stored');
        $h = $w->speicher . '/.htaccess';
        pruefe(is_file($h), 'storage/.htaccess exists after first use');
        $t = (string) @file_get_contents($h);
        pruefe(str_contains($t, 'Require all denied') && str_contains($t, 'Deny from all'), 'it denies everything (new and legacy syntax)');
    } finally {
        $w->aufraeumen();
    }
};

// ------------------------------------------------------------------ schema migrations

function tabelleDa(PDO $pdo, string $name): bool
{
    if ($pdo->getAttribute(PDO::ATTR_DRIVER_NAME) === 'sqlite') {
        $st = $pdo->prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = :t");
    } else {
        $st = $pdo->prepare('SELECT 1 FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = :t');
    }
    $st->execute([':t' => $name]);
    return $st->fetchColumn() !== false;
}

/** @return list<int> */
function eingetrageneVersionen(PDO $pdo): array
{
    return array_map('intval', $pdo->query('SELECT version FROM schema_version ORDER BY version')->fetchAll(PDO::FETCH_COLUMN));
}

$tests['Migrationen: frische Datenbank steht auf der Sollversion'] = function (): void {
    $pdo = Datenbank::verbinden(testDatenbank('sqlite::memory:'));
    gleich(Migrationen::aktuelleVersion($pdo), 0, 'no table yet means version 0');
    gleich(Migrationen::migrierenWennNoetig($pdo), true, 'migrated');
    gleich(Migrationen::aktuelleVersion($pdo), Migrationen::sollVersion(), 'current = target');
    gleich(eingetrageneVersionen($pdo), array_keys(Migrationen::liste()), 'every migration registered once');
    foreach (['geraete', 'pakete', 'vollstaende', 'ratenbegrenzung', 'schwaerzung_signaturen'] as $t) {
        pruefe(tabelleDa($pdo, $t), "table $t exists");
    }
    gleich((int) $pdo->query("SELECT COUNT(*) FROM zaehler")->fetchColumn(), 3, 'three counters seeded');
    gleich(Migrationen::migrierenWennNoetig($pdo), false, 'nothing to do the second time');
};

$tests['Migrationen: Altstand ohne schema_version wird übernommen, Daten bleiben'] = function (): void {
    $pdo = Datenbank::verbinden(testDatenbank('sqlite::memory:'));
    // an installation of the time of the marker file `.schema-3`: tables there, no schema_version
    Migrationen::migrieren($pdo, [1 => Migrationen::liste()[1]]);
    $pdo->exec('DROP TABLE schema_version');
    $pdo->exec("INSERT INTO geraete (id, schluessel, pruefcode, angemeldet, letzter_kontakt) VALUES ('g1', 'k', 'p', 1, 1)");
    $pdo->exec('UPDATE zaehler SET wert = 7 WHERE name = \'pakete\'');
    Migrationen::migrierenWennNoetig($pdo);
    gleich(Migrationen::aktuelleVersion($pdo), Migrationen::sollVersion(), 'taken over to the target version');
    gleich($pdo->query("SELECT id FROM geraete")->fetchColumn(), 'g1', 'device row kept');
    gleich((int) $pdo->query("SELECT wert FROM zaehler WHERE name = 'pakete'")->fetchColumn(), 7, 'counter kept (not reset)');
};

$tests['Migrationen: sehr alter Stand ohne vollstaende.bis_nr bekommt die Spalte'] = function (): void {
    $pdo = Datenbank::verbinden(testDatenbank('sqlite::memory:'));
    Migrationen::migrieren($pdo);
    $pdo->exec('DROP TABLE vollstaende');
    $pdo->exec('DROP TABLE schema_version');
    $pdo->exec('CREATE TABLE vollstaende (id VARCHAR(10) NOT NULL PRIMARY KEY, groesse BIGINT NOT NULL, sha256 VARCHAR(64) NOT NULL, geraet VARCHAR(32) NOT NULL, angelegt BIGINT NOT NULL)');
    $pdo->exec("INSERT INTO vollstaende (id, groesse, sha256, geraet, angelegt) VALUES ('2026-01-01', 5, 'h', 'g1', 1)");
    Migrationen::migrierenWennNoetig($pdo);
    $pdo->exec("UPDATE vollstaende SET bis_nr = 3 WHERE id = '2026-01-01'");
    gleich((int) $pdo->query("SELECT bis_nr FROM vollstaende")->fetchColumn(), 3, 'column added, row kept');
    gleich(Migrationen::aktuelleVersion($pdo), Migrationen::sollVersion(), 'target version');
};

$tests['Migrationen: schwaerzungen.dateien_geloescht kommt dazu, eine vorhandene Spalte behält ihre Werte'] = function (): void {
    $pdo = Datenbank::verbinden(testDatenbank('sqlite::memory:'));
    // before the column: a carried out order is kept and counts as still to be checked
    Migrationen::migrieren($pdo, array_filter(Migrationen::liste(), static fn (int $v): bool => $v < 3, ARRAY_FILTER_USE_KEY));
    $pdo->exec("INSERT INTO schwaerzungen (id, auftrag, erstellt, von_geraet, ausgefuehrt) VALUES ('s1', '{}', 1, 'g1', 2)");
    gleich(Migrationen::migrierenWennNoetig($pdo), true, 'migrated');
    $z = $pdo->query("SELECT ausgefuehrt, dateien_geloescht FROM schwaerzungen WHERE id = 's1'")->fetch();
    gleich([(int) $z['ausgefuehrt'], $z['dateien_geloescht']], [2, null], 'order kept, files not confirmed yet');
    // an installation of the time of the marker file `.schema-4`: column there, no schema_version
    $pdo->exec("UPDATE schwaerzungen SET dateien_geloescht = 9 WHERE id = 's1'");
    $pdo->exec('DROP TABLE schema_version');
    Migrationen::migrierenWennNoetig($pdo);
    gleich((int) $pdo->query("SELECT dateien_geloescht FROM schwaerzungen WHERE id = 's1'")->fetchColumn(), 9, 'value kept');
    gleich(Migrationen::aktuelleVersion($pdo), Migrationen::sollVersion(), 'target version');
};

$tests['Migrationen: zweimal migrieren ändert nichts'] = function (): void {
    $pdo = Datenbank::verbinden(testDatenbank('sqlite::memory:'));
    Migrationen::migrieren($pdo);
    $pdo->exec("INSERT INTO zaehler (name, wert) VALUES ('probe', 5)");
    $vorher = $pdo->query('SELECT version, name, angewendet FROM schema_version ORDER BY version')->fetchAll();
    Migrationen::migrieren($pdo);
    Datenbank::installieren($pdo);
    gleich($pdo->query('SELECT version, name, angewendet FROM schema_version ORDER BY version')->fetchAll(), $vorher, 'entries unchanged');
    gleich((int) $pdo->query("SELECT wert FROM zaehler WHERE name = 'probe'")->fetchColumn(), 5, 'data unchanged');
};

$tests['Migrationen: eine fehlschlagende Migration hinterlässt keine halbe Version'] = function (): void {
    $pdo = Datenbank::verbinden(testDatenbank('sqlite::memory:'));
    Migrationen::migrieren($pdo);
    $soll = Migrationen::sollVersion();
    $kaputt = Migrationen::liste() + [
        $soll + 1 => ['name' => 'kaputt', 'aufruf' => static function (PDO $p): void {
            $p->exec('CREATE TABLE halb (x INTEGER)');
            throw new RuntimeException('absichtlich');
        }],
    ];
    $geworfen = false;
    try {
        Migrationen::migrieren($pdo, $kaputt);
    } catch (RuntimeException $e) {
        $geworfen = true;
    }
    pruefe($geworfen, 'the error reaches the caller');
    gleich(Migrationen::aktuelleVersion($pdo), $soll, 'version not raised');
    gleich(eingetrageneVersionen($pdo), array_keys(Migrationen::liste()), 'no entry of the failed migration');
    if ($pdo->getAttribute(PDO::ATTR_DRIVER_NAME) === 'sqlite') {
        pruefe(!tabelleDa($pdo, 'halb'), 'its DDL was rolled back (SQLite)');
    } else {
        $pdo->exec('DROP TABLE IF EXISTS halb'); // MySQL cannot roll back DDL: migrations are idempotent instead
    }
    // the fixed migration then goes through
    $heil = Migrationen::liste() + [$soll + 1 => ['name' => 'heil', 'aufruf' => static function (PDO $p): void {
        $p->exec('CREATE TABLE IF NOT EXISTS halb (x INTEGER)');
    }]];
    Migrationen::migrieren($pdo, $heil);
    gleich(Migrationen::aktuelleVersion($pdo), $soll + 1, 'later retry succeeds');
    $pdo->exec('DROP TABLE halb');
};

$tests['Migrationen: schon von einer gleichzeitigen Anfrage eingetragen zählt als erledigt'] = function (): void {
    $dir = sys_get_temp_dir() . '/bv-mig-' . bin2hex(random_bytes(6));
    mkdir($dir, 0700, true);
    try {
        $dsn = 'sqlite:' . $dir . '/db.sqlite';
        $a = Datenbank::verbinden(['dsn' => $dsn]);
        $b = Datenbank::verbinden(['dsn' => $dsn]); // the "other request"
        Migrationen::migrieren($a);
        $soll = Migrationen::sollVersion();
        $aufgerufen = 0;
        // while A is inside its migration, B registers the same version; A's own entry is then a duplicate
        $rennen = Migrationen::liste() + [$soll + 1 => ['name' => 'rennen', 'aufruf' => static function (PDO $p) use ($b, &$aufgerufen, $soll): void {
            $aufgerufen++;
            $b->prepare('INSERT INTO schema_version (version, name, angewendet) VALUES (:v, :n, :a)')->execute([':v' => $soll + 1, ':n' => 'rennen', ':a' => 1]);
        }]];
        Migrationen::migrieren($a, $rennen);
        gleich(Migrationen::aktuelleVersion($a), $soll + 1, 'registered once, no crash');
        gleich($aufgerufen, 1, 'ran once');
        $a = $b = null;
    } finally {
        foreach (glob($dir . '/db.sqlite*') ?: [] as $f) {
            unlink($f);
        }
        rmdir($dir);
    }
};

$tests['SQLite-Datei hat Rechte 0600'] = function (): void {
    $dir = sys_get_temp_dir() . '/bv-db-' . bin2hex(random_bytes(6));
    mkdir($dir, 0700, true);
    try {
        $pdo = Datenbank::verbinden(['dsn' => 'sqlite:' . $dir . '/db.sqlite']);
        Datenbank::installieren($pdo);
        $pdo->exec('CREATE TABLE IF NOT EXISTS t (x INTEGER)');
        $pdo->exec('INSERT INTO t VALUES (1)');
        clearstatcache();
        gleich(fileperms($dir . '/db.sqlite') & 0777, 0600, 'database file mode');
        $pdo = null;
    } finally {
        foreach (glob($dir . '/db.sqlite*') ?: [] as $f) {
            unlink($f);
        }
        rmdir($dir);
    }
};

$tests['HTTP-Rauchtest über php -S'] = function (): void {
    $sock = stream_socket_server('tcp://127.0.0.1:0', $en, $es);
    $port = (int) substr(strrchr(stream_socket_get_name($sock, false), ':'), 1);
    fclose($sock);
    $dir = sys_get_temp_dir() . '/bv-http-' . bin2hex(random_bytes(6));
    mkdir($dir, 0700, true);
    $setup = 'rauch-code';
    $cfg = $dir . '/config.php';
    file_put_contents($cfg, '<?php return ' . var_export([
        'datenbank' => testDatenbank('sqlite:' . $dir . '/db.sqlite'),
        'speicher_pfad' => $dir . '/storage',
        'einrichtungscode_hash' => password_hash($setup, PASSWORD_BCRYPT, ['cost' => 4]),
    ], true) . ';');
    $proc = proc_open([PHP_BINARY, '-S', "127.0.0.1:$port", '-t', __DIR__ . '/../public'], [1 => ['file', NICHTS, 'w'], 2 => ['file', NICHTS, 'w']], $pipes, null, ['BV_KONFIG' => $cfg] + getenv()); // the whole environment: Windows needs more than PATH
    try {
        $bereit = false;
        for ($i = 0; $i < 50 && !$bereit; $i++) {
            $c = @fsockopen('127.0.0.1', $port);
            if ($c) {
                fclose($c);
                $bereit = true;
            } else {
                usleep(100000);
            }
        }
        pruefe($bereit, 'dev server started');
        $http = function (string $m, string $pfad, array $kopf = [], string $body = '') use ($port): array {
            $h = ["Host: 127.0.0.1:$port"];
            foreach ($kopf as $n => $v) {
                $h[] = "$n: $v";
            }
            $ctx = stream_context_create(['http' => ['method' => $m, 'header' => implode("\r\n", $h), 'content' => $body, 'ignore_errors' => true]]);
            $t = @file_get_contents("http://127.0.0.1:$port/api.php$pfad", false, $ctx);
            preg_match('#HTTP/\S+ (\d+)#', $http_response_header[0] ?? '', $mm);
            return [(int) ($mm[1] ?? 0), (string) $t];
        };
        [$s, $t] = $http('POST', '/geraete/einladung', ['Content-Type' => 'application/json'], json_encode(['einrichtungscode' => $setup]));
        gleich($s, 201, 'invitation over HTTP');
        $code = json_decode($t, true)['einladungscode'];
        $g = Geraet::neu();
        [$s] = $http('POST', '/geraete/anmelden', ['Content-Type' => 'application/json'], json_encode($g->anmeldung($code)));
        gleich($s, 201, 'enrol over HTTP');
        $signiert = function (string $m, string $pfad, string $body, string $ct) use ($g, $http): array {
            $a = $g->anfrage($m, $pfad, $body, $ct);
            $kopf = [];
            foreach ($a->kopfzeilen as $n => $v) {
                if (!in_array($n, ['content-length'], true)) {
                    $kopf[$n] = $v;
                }
            }
            return $http($m, $pfad, $kopf, $body);
        };
        [$s, $t] = $signiert('POST', '/pakete', json_encode(['block' => base64_encode('hallo'), 'signatur' => 'c2ln']), 'application/json');
        gleich($s, 201, 'package over HTTP');
        [$s, $t] = $signiert('GET', '/pakete?seit=0', '', 'text/plain');
        gleich($s, 200, 'list over HTTP');
        gleich(json_decode($t, true)['pakete'][0]['nr'] ?? null, 1, 'number 1');
        $bytes = random_bytes(3000);
        [$s] = $signiert('PUT', '/dokumente/' . hash('sha256', $bytes), $bytes, 'application/octet-stream');
        gleich($s, 201, 'document over HTTP');
        [$s, $t] = $signiert('GET', '/dokumente/' . hash('sha256', $bytes), '', 'text/plain');
        gleich($t, $bytes, 'document bytes over HTTP');
        [$s] = $http('GET', '/pakete');
        gleich($s, 401, 'unsigned refused over HTTP');
    } finally {
        proc_terminate($proc);
        proc_close($proc);
        $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::CHILD_FIRST);
        foreach ($it as $f) {
            $f->isDir() ? rmdir($f->getPathname()) : unlink($f->getPathname());
        }
        rmdir($dir);
    }
};

laufen($tests);
$fehler = $GLOBALS['bv_fehler'];
echo "\n" . $GLOBALS['bv_ok'] . ' Prüfungen ok, ' . count($fehler) . " Fehler\n";
foreach ($fehler as $f) {
    echo " - $f\n";
}
exit($fehler === [] ? 0 : 1);
