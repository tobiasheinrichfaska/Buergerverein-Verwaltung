<?php

declare(strict_types=1);

namespace Buergerverein\Server;

use PDO;

/**
 * The whole API behind one entry point. Stores opaque blocks; reads no content and checks no business rules.
 * Time is the server's own (injectable clock for tests).
 */
final class App
{
    public const STANDARD_GRENZEN = [
        'json_bytes' => 16384,
        'paket_bytes' => 262144,          // decoded block of a package: 256 KB
        'dokument_bytes' => 10485760,     // 10 MB
        'vollstand_bytes' => 67108864,    // 64 MB
        'pakete_je_abruf' => 100,
        'pakete_hoechstens' => 500,
        'antwort_bytes' => 8388608,       // soft cap of one package list answer
        'einladung_sekunden' => 604800,   // 7 days
        'anfragen_je_geraet_minute' => 300,
        'anfragen_je_adresse_minute' => 600,
        'offene_anfragen_je_adresse_minute' => 20, // enrolment and invitation by code
        'bezeichnung_zeichen' => 64,
        'auftrag_bytes' => 1048576,       // Z6: a deletion order or a rights extract (JSON)
        'sitzung_sekunden' => 86400,      // F': a login lasts a day
        'sperre_online_sekunden' => 300,  // F': an online write lock is free for others 5 minutes after the last contact
        'offline_hoechstens_sekunden' => 691200, // F': planned end of an offline lock at most 8 days ahead
        'bund_bytes' => 4096,             // F': a user's wrapped data key (opaque text)
        'vorschlaege_je_abruf' => 100,
    ];

    private const ID = '/^[0-9a-f]{32}$/';

    /** @var array<string,int> */
    private array $g;
    private \Closure $uhr;
    private Geraete $geraete;
    private Pakete $pakete;
    private Dateiablage $ablage;
    private Ratenbegrenzung $rate;
    private Schwaerzungen $schwaerzungen;
    private Benutzer $benutzer;
    private Schreibsperre $sperre;
    private Vorschlaege $vorschlaege;
    /** The user of this request's session, when the route asked for one. @var array<string,mixed>|null */
    private ?array $nutzer = null;

    /**
     * @param array<string,mixed> $konfig keys: einrichtungscode_hash, grenzen, benutzerrechte (F': reading needs a
     *        login with read right, writing the write lock; default off so older clients keep working), bcrypt_kosten
     */
    public function __construct(private PDO $pdo, string $speicher, private array $konfig = [], ?callable $uhr = null)
    {
        $this->g = array_merge(self::STANDARD_GRENZEN, $konfig['grenzen'] ?? []);
        $this->uhr = $uhr === null ? static fn (): int => time() : \Closure::fromCallable($uhr);
        $this->geraete = new Geraete($pdo);
        $this->pakete = new Pakete($pdo);
        $this->ablage = new Dateiablage($pdo, $speicher);
        $this->rate = new Ratenbegrenzung($pdo, $this->uhr);
        $this->schwaerzungen = new Schwaerzungen($pdo, $this->ablage, $this->geraete);
        $this->benutzer = new Benutzer($pdo, (int) ($konfig['bcrypt_kosten'] ?? 10));
        $this->sperre = new Schreibsperre($pdo, $this->g['sperre_online_sekunden']);
        $this->vorschlaege = new Vorschlaege($pdo);
    }

    public function verarbeiten(Anfrage $a): Antwort
    {
        try {
            $r = $this->ablauf($a);
        } catch (HttpFehler $e) {
            $r = $e->kennung === 'gesperrt'
                ? Antwort::json(403, ['gesperrt' => true])
                : Antwort::json($e->status, ['fehler' => $e->kennung], $e->kopf);
        } catch (\Throwable $e) {
            error_log('bv-server: ' . get_class($e) . ': ' . $e->getMessage());
            $r = Antwort::json(500, ['fehler' => 'intern']);
        }
        $r->kopf += [
            'Cache-Control' => 'no-store',
            'X-Content-Type-Options' => 'nosniff',
            'Referrer-Policy' => 'no-referrer',
            'Content-Security-Policy' => "default-src 'none'",
        ];
        return $r;
    }

    // ------------------------------------------------------------------ flow

    private function ablauf(Anfrage $a): Antwort
    {
        if (!in_array($a->methode, ['GET', 'HEAD', 'POST', 'PUT', 'DELETE'], true)) {
            throw new HttpFehler(405, 'methode-nicht-erlaubt', ['Allow' => 'GET, HEAD, POST, PUT, DELETE']);
        }
        $this->herkunftPruefen($a);
        [$spec, $treffer] = $this->route($a);
        [$handler, $auth, $typ, $limitArt] = $spec;
        $recht = $spec[4] ?? null;
        $jetzt = ($this->uhr)();

        $adresse = $a->adresse !== '' ? $a->adresse : '0.0.0.0';
        $ip = substr(hash('sha256', $adresse), 0, 32);
        $this->begrenzen('ip:' . $ip, $this->g['anfragen_je_adresse_minute'], $jetzt);
        $hatGeraet = $a->kopf('x-geraet') !== null;
        if ($auth === 'keine' || ($auth === 'optional' && !$hatGeraet)) {
            $this->begrenzen('ipu:' . $ip, $this->g['offene_anfragen_je_adresse_minute'], $jetzt);
        }

        $limit = match ($limitArt) {
            'json' => $this->g['json_bytes'],
            'auftrag' => $this->g['auftrag_bytes'],
            'paket' => 4 * intdiv($this->g['paket_bytes'] + 2, 3) + 2048,
            'dokument' => $this->g['dokument_bytes'],
            'vollstand' => $this->g['vollstand_bytes'],
            default => 1024,
        };
        $braucheGeraet = $auth === 'pflicht' || $auth === 'verwalter' || ($auth === 'optional' && $hatGeraet);
        if ($braucheGeraet) {
            // reject early: no body is read for a request without device headers or from an unknown device
            $kennung = $a->kopf('x-geraet');
            if ($kennung === null || $a->kopf('x-signatur') === null || preg_match(self::ID, $kennung) !== 1) {
                throw new HttpFehler(401, 'anmeldung-fehlt');
            }
            if ($this->geraete->finden($kennung) === null) {
                throw new HttpFehler(401, 'anmeldung-ungueltig');
            }
        }
        $inhalt = $a->inhalt($limit);
        if ($typ !== 'keine') {
            $erwartet = $typ === 'json' ? 'application/json' : 'application/octet-stream';
            $ct = strtolower(trim(explode(';', (string) $a->kopf('content-type'))[0]));
            if ($ct !== $erwartet) {
                throw new HttpFehler(415, 'inhaltstyp-nicht-erlaubt');
            }
        }

        $geraet = null;
        if ($braucheGeraet) {
            $geraet = $this->authentifizieren($a, $inhalt, $jetzt);
            if (($auth === 'verwalter' || $auth === 'optional') && (int) $geraet['verwalter'] !== 1) {
                throw new HttpFehler(403, 'nicht-erlaubt');
            }
        }
        $this->nutzer = null;
        if ($recht !== null && $geraet !== null) {
            // '!' = always (the F' routes); without it only when the club switched the rights on
            $immer = $recht[0] === '!';
            $recht = ltrim($recht, '!');
            if ($immer || ($this->konfig['benutzerrechte'] ?? false) === true) {
                $this->nutzer = $this->nutzerPruefen($a, (string) $geraet['id'], $recht, $jetzt);
            }
        }
        return $this->$handler($a, $inhalt, $geraet, $treffer, $jetzt);
    }

    /**
     * The user of a valid session on this device, with the right the route needs (`lesen`, `schreiben`; `sitzung`,
     * `sperre` and `vollstand` need a login with write right or only a login). Rights are read live.
     *
     * @return array<string,mixed>
     */
    private function nutzerPruefen(Anfrage $a, string $geraetId, string $recht, int $jetzt): array
    {
        $token = $a->kopf('x-sitzung');
        $n = $token === null ? null : $this->benutzer->sitzung($token, $geraetId, $jetzt);
        if ($n === null) {
            throw new HttpFehler(401, 'sitzung-fehlt');
        }
        $darf = match ($recht) {
            'sitzung' => true,
            'lesen' => (int) $n['lesen'] === 1,
            default => (int) $n['schreiben'] === 1, // schreiben, sperre, vollstand
        };
        if (!$darf) {
            throw new HttpFehler(403, 'nicht-erlaubt');
        }
        return $n;
    }

    /** @return array{0:array{0:string,1:string,2:string,3:string},1:list<string>} */
    private function route(Anfrage $a): array
    {
        $routen = [
            '#^/geraete/einladung$#' => ['POST' => ['einladung', 'optional', 'json', 'json']],
            '#^/geraete/anmelden$#' => ['POST' => ['anmelden', 'keine', 'json', 'json']],
            '#^/geraete/lebenszeichen$#' => ['POST' => ['lebenszeichen', 'pflicht', 'json', 'json']],
            '#^/geraete/sperren$#' => ['POST' => ['sperren', 'verwalter', 'json', 'json']],
            '#^/geraete/entsperren$#' => ['POST' => ['entsperren', 'verwalter', 'json', 'json']],
            '#^/geraete$#' => ['GET' => ['geraeteListe', 'verwalter', 'keine', 'keine']],
            '#^/geraete/rechteauszug$#' => ['POST' => ['rechteauszug', 'verwalter', 'json', 'auftrag']],
            '#^/schwaerzungen$#' => [
                'POST' => ['schwaerzungSignieren', 'pflicht', 'json', 'auftrag'],
                'GET' => ['schwaerzungenListe', 'pflicht', 'keine', 'keine'],
            ],
            '#^/pakete$#' => [
                'POST' => ['paketAblegen', 'pflicht', 'json', 'paket', 'sperre'],
                'GET' => ['paketeAbrufen', 'pflicht', 'keine', 'keine', 'lesen'],
            ],
            '#^/benutzer$#' => [
                'POST' => ['benutzerAnlegen', 'verwalter', 'json', 'json'],
                'GET' => ['benutzerListe', 'verwalter', 'keine', 'keine'],
            ],
            '#^/benutzer/rechte$#' => ['POST' => ['benutzerRechte', 'verwalter', 'json', 'json']],
            '#^/benutzer/entfernen$#' => ['POST' => ['benutzerEntfernen', 'verwalter', 'json', 'json']],
            '#^/benutzer/anmelden$#' => ['POST' => ['benutzerAnmelden', 'pflicht', 'json', 'json']],
            '#^/benutzer/abmelden$#' => ['POST' => ['benutzerAbmelden', 'pflicht', 'json', 'json', '!sitzung']],
            '#^/benutzer/passphrase$#' => ['POST' => ['benutzerPassphrase', 'pflicht', 'json', 'json', '!sitzung']],
            '#^/sperre$#' => [
                'GET' => ['sperreStatus', 'pflicht', 'keine', 'keine', '!lesen'],
                'POST' => ['sperreAnfordern', 'pflicht', 'json', 'json', '!schreiben'],
            ],
            '#^/sperre/signal$#' => ['POST' => ['sperreSignal', 'pflicht', 'json', 'json', '!schreiben']],
            '#^/sperre/freigeben$#' => ['POST' => ['sperreFreigeben', 'pflicht', 'json', 'json', '!schreiben']],
            '#^/sperre/aufheben$#' => ['POST' => ['sperreAufheben', 'pflicht', 'json', 'json', '!schreiben']],
            '#^/vorschlaege$#' => [
                'POST' => ['vorschlagAblegen', 'pflicht', 'json', 'paket', '!schreiben'],
                'GET' => ['vorschlaegeListe', 'pflicht', 'keine', 'keine', '!schreiben'],
            ],
            '#^/vorschlaege/([0-9]{1,15})$#' => ['DELETE' => ['vorschlagLoeschen', 'pflicht', 'keine', 'keine', '!schreiben']],
            '#^/dokumente/([0-9a-f]{64})$#' => [
                'PUT' => ['dokumentAblegen', 'pflicht', 'roh', 'dokument', 'schreiben'],
                'GET' => ['dokumentHolen', 'pflicht', 'keine', 'keine', 'lesen'],
                'HEAD' => ['dokumentHolen', 'pflicht', 'keine', 'keine', 'lesen'],
                'DELETE' => ['dokumentLoeschen', 'verwalter', 'keine', 'keine'],
            ],
            '#^/vollstaende$#' => ['GET' => ['vollstaendeListe', 'pflicht', 'keine', 'keine', 'lesen']],
            '#^/vollstaende/([0-9]{4}-[0-9]{2}-[0-9]{2})$#' => [
                'PUT' => ['vollstandAblegen', 'pflicht', 'roh', 'vollstand', 'vollstand'],
                'GET' => ['vollstandHolen', 'pflicht', 'keine', 'keine', 'lesen'],
            ],
        ];
        foreach ($routen as $muster => $methoden) {
            if (preg_match($muster, $a->pfad, $m) !== 1) {
                continue;
            }
            if (!isset($methoden[$a->methode])) {
                throw new HttpFehler(405, 'methode-nicht-erlaubt', ['Allow' => implode(', ', array_keys($methoden))]);
            }
            return [$methoden[$a->methode], array_slice($m, 1)];
        }
        throw new HttpFehler(404, 'nicht-gefunden');
    }

    /** Same origin only: an Origin header, if sent, must name this host. No CORS headers are ever sent. */
    private function herkunftPruefen(Anfrage $a): void
    {
        $o = $a->kopf('origin');
        if ($o === null) {
            return;
        }
        $host = parse_url($o, PHP_URL_HOST);
        $port = parse_url($o, PHP_URL_PORT);
        $ziel = is_string($host) ? $host . ($port !== null && $port !== false ? ':' . $port : '') : '';
        if ($ziel === '' || strcasecmp($ziel, (string) $a->kopf('host')) !== 0) {
            throw new HttpFehler(403, 'herkunft-nicht-erlaubt');
        }
    }

    private function begrenzen(string $schluessel, int $limit, int $jetzt): void
    {
        if (!$this->rate->zaehlen($schluessel, $limit)) {
            throw new HttpFehler(429, 'zu-viele-anfragen', ['Retry-After' => (string) (60 - $jetzt % 60)]);
        }
    }

    /** Login limit key: user name and device, so one device's failures do not lock the user out elsewhere. */
    private function loginSchluessel(string $name, string $geraetId): string
    {
        return 'login:' . substr(hash('sha256', $name . "\0" . $geraetId), 0, 24);
    }

    /**
     * Only FAILED logins count: at 5 failures in this minute, even the right secret waits (429). The attempt
     * is counted before the secret is checked, so parallel ones cannot all pass; a correct secret takes its
     * count back.
     */
    private function versuchZaehlen(string $schluessel, int $jetzt): void
    {
        if (!$this->rate->zaehlen($schluessel, 5)) {
            throw new HttpFehler(429, 'zu-viele-anfragen', ['Retry-After' => (string) (60 - $jetzt % 60)]);
        }
    }

    /** @return array<string,mixed> the device row */
    private function authentifizieren(Anfrage $a, Inhalt $inhalt, int $jetzt): array
    {
        $id = $a->kopf('x-geraet');
        $zaehler = $a->kopf('x-zaehler');
        $einmal = $a->kopf('x-einmalwert');
        $sig = $a->kopf('x-signatur');
        if ($id === null || $zaehler === null || $einmal === null || $sig === null
            || preg_match(self::ID, $id) !== 1
            || preg_match('/^[1-9][0-9]{0,15}$/', $zaehler) !== 1
            || preg_match('/^[A-Za-z0-9_-]{8,64}$/', $einmal) !== 1) {
            throw new HttpFehler(401, 'anmeldung-fehlt');
        }
        $zeile = $this->geraete->finden($id);
        $sigBytes = Pruefer::signaturBytes($sig);
        if ($zeile === null || $sigBytes === null) {
            throw new HttpFehler(401, 'anmeldung-ungueltig');
        }
        $daten = Pruefer::kanonisch($a->methode, $a->pfadMitAbfrage(), $inhalt->sha256, $zaehler, $einmal);
        if (!Pruefer::pruefen((string) $zeile['schluessel'], $daten, $sigBytes)) {
            throw new HttpFehler(401, 'anmeldung-ungueltig');
        }
        if ((int) $zeile['gesperrt'] === 1) {
            throw HttpFehler::gesperrt();
        }
        if (!$this->geraete->kontakt($id, (int) $zaehler, $jetzt)) {
            throw new HttpFehler(409, 'wiederholung');
        }
        $this->begrenzen('g:' . $id, $this->g['anfragen_je_geraet_minute'], $jetzt);
        return $zeile;
    }

    /** @return array<string,mixed> */
    private function json(Inhalt $i, int $tiefe = 8): array
    {
        $d = json_decode($i->text(), true, $tiefe);
        if (!is_array($d) || ($d !== [] && array_is_list($d))) {
            throw new HttpFehler(400, 'ungueltige-anfrage');
        }
        return $d;
    }

    // -------------------------------------------------------------- devices

    /** @param array<string,mixed>|null $g */
    private function einladung(Anfrage $a, Inhalt $i, ?array $g, array $m, int $jetzt): Antwort
    {
        $d = $this->json($i);
        if ($g !== null) {
            $verwalter = ($d['verwalter'] ?? false) === true;
            $von = (string) $g['id'];
        } else {
            // First set-up or recovery: only while no active verwalter device exists.
            $code = $d['einrichtungscode'] ?? null;
            $hash = (string) ($this->konfig['einrichtungscode_hash'] ?? '');
            if (!is_string($code) || $hash === '' || strlen($code) > 200 || !password_verify($code, $hash)) {
                throw new HttpFehler(403, 'einrichtungscode-ungueltig');
            }
            if ($this->geraete->verwalterVorhanden()) {
                throw new HttpFehler(403, 'einrichtung-abgeschlossen');
            }
            $verwalter = true;
            $von = null;
        }
        $code = $this->geraete->einladungErstellen($jetzt, $this->g['einladung_sekunden'], $verwalter, $von);
        return Antwort::json(201, ['einladungscode' => $code, 'gueltigBis' => $jetzt + $this->g['einladung_sekunden'], 'verwalter' => $verwalter]);
    }

    private function anmelden(Anfrage $a, Inhalt $i, ?array $g, array $m, int $jetzt): Antwort
    {
        $d = $this->json($i);
        $code = $d['einladungscode'] ?? null;
        $id = $d['geraetId'] ?? null;
        $schluessel = $d['oeffentlicherSchluessel'] ?? null;
        $pruef = $d['pruefcode'] ?? null;
        $bez = $d['bezeichnung'] ?? '';
        if (!is_string($code) || preg_match(self::ID, $code) !== 1
            || !is_string($id) || preg_match(self::ID, $id) !== 1
            || !is_string($schluessel) || !is_string($pruef) || !is_string($bez)
            || mb_strlen($bez) > $this->g['bezeichnung_zeichen'] || preg_match('/[\x00-\x1f\x7f]/', $bez) === 1) {
            throw new HttpFehler(400, 'ungueltige-anfrage');
        }
        $der = Pruefer::schluesselNormalisieren($schluessel);
        $pc = strtolower((string) preg_replace('/[^0-9a-fA-F]/', '', $pruef));
        if ($der === null || strlen($pc) < 32 || strlen($pc) > 64) {
            throw new HttpFehler(400, 'ungueltige-anfrage');
        }
        $vorhanden = $this->geraete->finden($id);
        if ($vorhanden !== null) {
            throw (int) $vorhanden['gesperrt'] === 1 ? HttpFehler::gesperrt() : new HttpFehler(409, 'geraet-existiert');
        }
        $verwalter = $this->geraete->anmelden($code, $id, $der, $pc, $bez, $jetzt);
        return Antwort::json(201, ['geraetId' => $id, 'verwalter' => $verwalter, 'serverzeit' => $jetzt]);
    }

    private function lebenszeichen(Anfrage $a, Inhalt $i, ?array $g, array $m, int $jetzt): Antwort
    {
        return Antwort::json(200, ['ok' => true, 'serverzeit' => $jetzt]);
    }

    private function sperren(Anfrage $a, Inhalt $i, ?array $g, array $m, int $jetzt): Antwort
    {
        return $this->sperrmarke($i, $g, true, $jetzt);
    }

    private function entsperren(Anfrage $a, Inhalt $i, ?array $g, array $m, int $jetzt): Antwort
    {
        return $this->sperrmarke($i, $g, false, $jetzt);
    }

    /** @param array<string,mixed>|null $g */
    private function sperrmarke(Inhalt $i, ?array $g, bool $sperren, int $jetzt): Antwort
    {
        $id = $this->json($i)['geraetId'] ?? null;
        if (!is_string($id) || preg_match(self::ID, $id) !== 1) {
            throw new HttpFehler(400, 'ungueltige-anfrage');
        }
        if ($sperren && $g !== null && $id === $g['id']) {
            throw new HttpFehler(400, 'eigenes-geraet');
        }
        if (!$this->geraete->sperren($id, $sperren, $jetzt)) {
            throw new HttpFehler(404, 'nicht-gefunden');
        }
        return Antwort::json(200, ['ok' => true, 'geraetId' => $id, 'gesperrt' => $sperren]);
    }

    private function geraeteListe(Anfrage $a, ?Inhalt $i, ?array $g, array $m, int $jetzt): Antwort
    {
        $liste = [];
        foreach ($this->geraete->liste() as $z) {
            $liste[] = [
                'geraetId' => $z['id'],
                'bezeichnung' => $z['bezeichnung'],
                'pruefcode' => $z['pruefcode'],
                'schluesselSha256' => Pruefer::fingerabdruck((string) $z['schluessel']),
                'verwalter' => (int) $z['verwalter'] === 1,
                'gesperrt' => (int) $z['gesperrt'] === 1,
                'gesperrtAm' => $z['gesperrt_am'] === null ? null : (int) $z['gesperrt_am'],
                'angemeldet' => (int) $z['angemeldet'],
                'letzterKontakt' => (int) $z['letzter_kontakt'],
                'tageOhneKontakt' => intdiv(max(0, $jetzt - (int) $z['letzter_kontakt']), 86400),
            ];
        }
        return Antwort::json(200, ['geraete' => $liste, 'serverzeit' => $jetzt, 'protokoll' => $this->schwaerzungen->protokollListe(50)]);
    }

    // ------------------------------------------------------------ redaction (Z6)

    private function rechteauszug(Anfrage $a, Inhalt $i, ?array $g, array $m, int $jetzt): Antwort
    {
        $d = $this->json($i, 16);
        $e = $d['eintraege'] ?? null;
        if (!is_array($e) || !array_is_list($e) || array_keys($d) !== ['eintraege']) {
            throw new HttpFehler(400, 'ungueltige-anfrage');
        }
        $n = $this->schwaerzungen->rechteauszugSetzen($e, (string) $g['id'], $jetzt);
        return Antwort::json(200, ['ok' => true, 'geraete' => $n]);
    }

    private function schwaerzungSignieren(Anfrage $a, Inhalt $i, ?array $g, array $m, int $jetzt): Antwort
    {
        $d = $this->json($i);
        $text = $d['auftrag'] ?? null;
        $sig = $d['signatur'] ?? null;
        if (!is_string($text) || $text === '' || !is_string($sig) || count($d) !== 2) {
            throw new HttpFehler(400, 'ungueltige-anfrage');
        }
        $r = $this->schwaerzungen->signieren($text, $sig, $g, $this->g['paket_bytes'], $jetzt);
        return Antwort::json(200, $r);
    }

    private function schwaerzungenListe(Anfrage $a, ?Inhalt $i, ?array $g, array $m, int $jetzt): Antwort
    {
        return Antwort::json(200, ['schwaerzungen' => $this->schwaerzungen->liste($jetzt)]);
    }

    // -------------------------------------------------------------- packages

    private function paketAblegen(Anfrage $a, Inhalt $i, ?array $g, array $m, int $jetzt): Antwort
    {
        if ($this->nutzer !== null) {
            $this->sperreHalten($a, $g, $jetzt);
        }
        $d = $this->json($i);
        $block = $d['block'] ?? null;
        $sig = $d['signatur'] ?? null;
        if (!is_string($block) || $block === '' || !is_string($sig) || preg_match('#^[A-Za-z0-9+/_=-]{1,1024}$#', $sig) !== 1) {
            throw new HttpFehler(400, 'ungueltige-anfrage');
        }
        if (strlen($block) > 4 * intdiv($this->g['paket_bytes'] + 2, 3)) {
            throw new HttpFehler(413, 'zu-gross');
        }
        $roh = base64_decode($block, true);
        if ($roh === false || $roh === '') {
            throw new HttpFehler(400, 'ungueltige-anfrage');
        }
        if (strlen($roh) > $this->g['paket_bytes']) {
            throw new HttpFehler(413, 'zu-gross');
        }
        // Z6: the old bytes of a package an order replaced are not stored again (the old number comes back)
        $entfernt = $this->schwaerzungen->entfernt(hash('sha256', $roh));
        if ($entfernt !== null) {
            return Antwort::json(200, ['nr' => $entfernt, 'kennung' => hash('sha256', $roh), 'neu' => false]);
        }
        $r = $this->pakete->ablegen($block, strlen($roh), hash('sha256', $roh), $sig, (string) $g['id'], $jetzt);
        return Antwort::json($r['neu'] ? 201 : 200, $r);
    }

    private function paketeAbrufen(Anfrage $a, ?Inhalt $i, ?array $g, array $m, int $jetzt): Antwort
    {
        $q = $a->abfrage();
        $seit = $q['seit'] ?? '0';
        $limit = $q['limit'] ?? (string) $this->g['pakete_je_abruf'];
        if (preg_match('/^[0-9]{1,15}$/', $seit) !== 1 || preg_match('/^[1-9][0-9]{0,5}$/', $limit) !== 1) {
            throw new HttpFehler(400, 'ungueltige-anfrage');
        }
        $r = $this->pakete->seit((int) $seit, min((int) $limit, $this->g['pakete_hoechstens']), $this->g['antwort_bytes']);
        $r['serverzeit'] = $jetzt;
        return Antwort::json(200, $r);
    }

    // ------------------------------------------------------------- documents

    /** `speicher_grenze_bytes` (0 = off): global cap on stored documents + full states; $zuwachs = bytes this write adds. */
    private function speicherGrenzePruefen(int $zuwachs): void
    {
        $grenze = (int) ($this->konfig['speicher_grenze_bytes'] ?? 0);
        if ($grenze > 0 && $zuwachs > 0 && $this->ablage->gesamtBytes() + $zuwachs > $grenze) {
            throw new HttpFehler(413, 'zu-gross');
        }
    }

    private function dokumentAblegen(Anfrage $a, Inhalt $i, ?array $g, array $m, int $jetzt): Antwort
    {
        $z = $this->ablage->dokumentZeile($m[0]);
        $this->speicherGrenzePruefen($z === null ? $i->groesse : 0);
        $r = $this->ablage->dokumentAblegen($m[0], $i, (string) $g['id'], $jetzt);
        return Antwort::json($r['neu'] ? 201 : 200, ['kennung' => $m[0], 'groesse' => $r['groesse']]);
    }

    private function dokumentHolen(Anfrage $a, ?Inhalt $i, ?array $g, array $m, int $jetzt): Antwort
    {
        $pfad = $this->ablage->dokumentPfad($m[0]);
        $zeile = $this->ablage->dokumentZeile($m[0]);
        // a cut-off file counts as missing, so the client sends it again
        if (!is_file($pfad) || ($zeile !== null && filesize($pfad) !== (int) $zeile['groesse'])) {
            throw new HttpFehler(404, 'nicht-gefunden');
        }
        $laenge = (int) filesize($pfad);
        $r = $a->methode === 'HEAD' ? new Antwort(200, ['Content-Type' => 'application/octet-stream'], null, null, $laenge) : Antwort::datei($pfad, $laenge);
        $r->kopf['ETag'] = '"' . $m[0] . '"';
        return $r;
    }

    private function dokumentLoeschen(Anfrage $a, ?Inhalt $i, ?array $g, array $m, int $jetzt): Antwort
    {
        if (!$this->ablage->dokumentLoeschen($m[0])) {
            throw new HttpFehler(404, 'nicht-gefunden');
        }
        return Antwort::json(200, ['ok' => true]);
    }

    // ------------------------------------------------------------- snapshots

    private function vollstandAblegen(Anfrage $a, Inhalt $i, ?array $g, array $m, int $jetzt): Antwort
    {
        if (!Dateiablage::datumPruefen($m[0])) {
            throw new HttpFehler(400, 'ungueltiges-datum');
        }
        $bis = $a->kopf('x-bis-nr');
        $bisNr = $bis !== null && preg_match('/^[0-9]{1,15}$/', $bis) === 1 ? (int) $bis : null;
        if ($this->nutzer !== null) {
            // F': a full state covers the head. Its writer holds the write lock, or an offline lock stands (the head
            // cannot move) and a user with write right hands it in
            $kopf = $this->pakete->kopf();
            if ($bisNr === null || $bisNr > $kopf) {
                throw new HttpFehler(400, 'bis-nr-ungueltig');
            }
            $marke = $a->kopf('x-sperrmarke');
            $haelt = $marke !== null && $this->sperre->haelt($marke, (string) $this->nutzer['name'], (string) $g['id']) !== null;
            $z = $this->sperre->zeile();
            $offline = $z !== null && $z['art'] === 'offline';
            if (!$haelt && !$offline) {
                throw new HttpFehler(423, 'sperre-fehlt');
            }
            if ($bisNr !== $kopf) {
                throw new HttpFehler(409, 'nicht-aktuell');
            }
            if ($haelt) {
                $this->sperre->signal((string) $marke, $jetzt);
            }
        }
        $alt = $this->ablage->vollstandZeile($m[0]);
        $this->speicherGrenzePruefen($i->groesse - ($alt === null ? 0 : (int) $alt['groesse']));
        $r = $this->ablage->vollstandAblegen($m[0], $i, (string) $g['id'], $jetzt, $bisNr);
        if ($this->nutzer !== null) {
            $this->aufraeumen($jetzt);
        }
        return Antwort::json($r['neu'] ? 201 : 200, ['id' => $m[0], 'groesse' => $r['groesse'], 'sha256' => $r['sha256'], 'bisNr' => $bisNr]);
    }

    private function vollstaendeListe(Anfrage $a, ?Inhalt $i, ?array $g, array $m, int $jetzt): Antwort
    {
        $l = [];
        foreach ($this->ablage->vollstaende() as $z) {
            $l[] = ['id' => $z['id'], 'groesse' => (int) $z['groesse'], 'sha256' => $z['sha256'], 'geraet' => $z['geraet'], 'zeit' => (int) $z['angelegt']];
        }
        return Antwort::json(200, ['vollstaende' => $l]);
    }

    private function vollstandHolen(Anfrage $a, ?Inhalt $i, ?array $g, array $m, int $jetzt): Antwort
    {
        if (!Dateiablage::datumPruefen($m[0])) {
            throw new HttpFehler(404, 'nicht-gefunden');
        }
        $pfad = $this->ablage->vollstandPfad($m[0]);
        if (!is_file($pfad)) {
            throw new HttpFehler(404, 'nicht-gefunden');
        }
        return Antwort::datei($pfad, (int) filesize($pfad));
    }

    // ------------------------------------------------------ F': write lock, users, proposals

    /** The mark in the header must be the lock's, held by this user on this device; counts as a contact. */
    private function sperreHalten(Anfrage $a, ?array $g, int $jetzt): void
    {
        $marke = $a->kopf('x-sperrmarke');
        if ($marke === null || preg_match('/^[0-9a-f]{32}$/', $marke) !== 1
            || $this->sperre->haelt($marke, (string) $this->nutzer['name'], (string) $g['id']) === null) {
            throw new HttpFehler(423, 'sperre-fehlt');
        }
        $this->sperre->signal($marke, $jetzt);
    }

    /**
     * Keeps the newest 4 days, 4 weeks and 12 months of full states. Packages are never deleted (SRV-1/ABG-1):
     * a package may go only once every non-blocked device has applied it or a second device confirmed a full
     * state covering it, and the server can establish neither (`seit` of a fetch is no proof of a device's
     * stand, a confirmation mark is an encrypted transaction). Full states can go: the packages still hold
     * everything they were made from.
     */
    private function aufraeumen(int $jetzt): void
    {
        $ids = array_column($this->ablage->vollstaende(), 'id');
        $w = Aufbewahrung::auswaehlen($ids);
        foreach ($w['loeschen'] as $id) {
            try {
                $this->ablage->vollstandLoeschen($id);
            } catch (\RuntimeException $e) {
                // the upload itself succeeded; the next one tries again
                error_log('bv-server: retention: ' . $e->getMessage());
            }
        }
        if ($w['loeschen'] !== []) {
            $this->schwaerzungen->protokoll($jetzt, 'aufbewahrung', null, count($w['loeschen']) . ' Vollstände entfernt, keine Pakete');
        }
    }

    private function benutzerAnlegen(Anfrage $a, Inhalt $i, ?array $g, array $m, int $jetzt): Antwort
    {
        $d = $this->json($i);
        $bund = $d['bund'] ?? '';
        if (!Benutzer::namePruefen($d['name'] ?? null) || !Benutzer::geheimnisPruefen($d['auth'] ?? null)
            || !is_bool($d['lesen'] ?? null) || !is_bool($d['schreiben'] ?? null)
            || !is_string($bund) || strlen($bund) > $this->g['bund_bytes']) {
            throw new HttpFehler(400, 'ungueltige-anfrage');
        }
        $this->benutzer->anlegen($d['name'], $d['auth'], $d['lesen'], $d['schreiben'], $bund, $jetzt);
        $this->schwaerzungen->protokoll($jetzt, 'benutzer-angelegt', (string) $g['id'], 'Benutzer ' . $d['name']);
        return Antwort::json(201, ['ok' => true, 'name' => $d['name']]);
    }

    private function benutzerListe(Anfrage $a, ?Inhalt $i, ?array $g, array $m, int $jetzt): Antwort
    {
        $liste = [];
        foreach ($this->benutzer->liste() as $z) {
            $liste[] = [
                'name' => $z['name'],
                'lesen' => (int) $z['lesen'] === 1,
                'schreiben' => (int) $z['schreiben'] === 1,
                'angelegt' => (int) $z['angelegt'],
                'letzteAnmeldung' => $z['letzte_anmeldung'] === null ? null : (int) $z['letzte_anmeldung'],
            ];
        }
        return Antwort::json(200, ['benutzer' => $liste, 'serverzeit' => $jetzt]);
    }

    private function benutzerRechte(Anfrage $a, Inhalt $i, ?array $g, array $m, int $jetzt): Antwort
    {
        $d = $this->json($i);
        if (!Benutzer::namePruefen($d['name'] ?? null) || !is_bool($d['lesen'] ?? null) || !is_bool($d['schreiben'] ?? null)) {
            throw new HttpFehler(400, 'ungueltige-anfrage');
        }
        if ($this->benutzer->finden($d['name']) === null) {
            throw new HttpFehler(404, 'nicht-gefunden');
        }
        $this->benutzer->rechteSetzen($d['name'], $d['lesen'], $d['schreiben']);
        $this->schwaerzungen->protokoll($jetzt, 'benutzer-rechte', (string) $g['id'], 'Benutzer ' . $d['name'] . ': lesen ' . ($d['lesen'] ? 'ja' : 'nein') . ', schreiben ' . ($d['schreiben'] ? 'ja' : 'nein'));
        return Antwort::json(200, ['ok' => true]);
    }

    private function benutzerEntfernen(Anfrage $a, Inhalt $i, ?array $g, array $m, int $jetzt): Antwort
    {
        $d = $this->json($i);
        if (!Benutzer::namePruefen($d['name'] ?? null)) {
            throw new HttpFehler(400, 'ungueltige-anfrage');
        }
        if (!$this->benutzer->entfernen($d['name'])) {
            throw new HttpFehler(404, 'nicht-gefunden');
        }
        $this->schwaerzungen->protokoll($jetzt, 'benutzer-entfernt', (string) $g['id'], 'Benutzer ' . $d['name']);
        return Antwort::json(200, ['ok' => true]);
    }

    /** Login: only a correct secret gets the session and the user's wrapped data key. */
    private function benutzerAnmelden(Anfrage $a, Inhalt $i, ?array $g, array $m, int $jetzt): Antwort
    {
        $d = $this->json($i);
        if (!Benutzer::namePruefen($d['name'] ?? null) || !Benutzer::geheimnisPruefen($d['auth'] ?? null)) {
            throw new HttpFehler(400, 'ungueltige-anfrage');
        }
        $schluessel = $this->loginSchluessel($d['name'], (string) $g['id']);
        $this->versuchZaehlen($schluessel, $jetzt);
        $n = $this->benutzer->pruefen($d['name'], $d['auth']);
        if ($n === null) {
            throw new HttpFehler(401, 'anmeldung-falsch');
        }
        $this->rate->zuruecknehmen($schluessel, $jetzt);
        if ((int) $n['lesen'] !== 1) {
            throw new HttpFehler(403, 'nicht-erlaubt');
        }
        $token = $this->benutzer->sitzungErstellen($d['name'], (string) $g['id'], $jetzt, $this->g['sitzung_sekunden']);
        return Antwort::json(200, [
            'sitzung' => $token,
            'gueltigBis' => $jetzt + $this->g['sitzung_sekunden'],
            'benutzer' => $n['name'],
            'lesen' => true,
            'schreiben' => (int) $n['schreiben'] === 1,
            'bund' => $n['bund'],
            'serverzeit' => $jetzt,
        ]);
    }

    private function benutzerAbmelden(Anfrage $a, Inhalt $i, ?array $g, array $m, int $jetzt): Antwort
    {
        $this->benutzer->sitzungBeenden((string) $a->kopf('x-sitzung'));
        return Antwort::json(200, ['ok' => true]);
    }

    /** A new passphrase: the old login secret proves it, the new secret and the re-wrapped key replace the old. */
    private function benutzerPassphrase(Anfrage $a, Inhalt $i, ?array $g, array $m, int $jetzt): Antwort
    {
        $d = $this->json($i);
        $bund = $d['bund'] ?? null;
        if (!Benutzer::geheimnisPruefen($d['authAlt'] ?? null) || !Benutzer::geheimnisPruefen($d['authNeu'] ?? null)
            || !is_string($bund) || strlen($bund) > $this->g['bund_bytes']) {
            throw new HttpFehler(400, 'ungueltige-anfrage');
        }
        $name = (string) $this->nutzer['name'];
        $schluessel = $this->loginSchluessel($name, (string) $g['id']);
        $this->versuchZaehlen($schluessel, $jetzt);
        if ($this->benutzer->pruefen($name, $d['authAlt']) === null) {
            throw new HttpFehler(401, 'anmeldung-falsch');
        }
        $this->rate->zuruecknehmen($schluessel, $jetzt);
        $this->benutzer->geheimnisSetzen($name, $d['authNeu'], $bund, (string) $a->kopf('x-sitzung'));
        return Antwort::json(200, ['ok' => true]);
    }

    private function sperreStatus(Anfrage $a, ?Inhalt $i, ?array $g, array $m, int $jetzt): Antwort
    {
        $r = ['sperre' => $this->sperre->status($jetzt), 'kopf' => $this->pakete->kopf(), 'serverzeit' => $jetzt];
        $marke = $a->kopf('x-sperrmarke');
        if ($marke !== null && preg_match('/^[0-9a-f]{32}$/', $marke) === 1) {
            $r['meine'] = [
                'gueltig' => $this->sperre->haelt($marke, (string) $this->nutzer['name'], (string) $g['id']) !== null,
                'aufgehoben' => $this->sperre->aufgehobene($marke) !== null,
            ];
        }
        return Antwort::json(200, $r);
    }

    private function sperreAnfordern(Anfrage $a, Inhalt $i, ?array $g, array $m, int $jetzt): Antwort
    {
        $d = $this->json($i);
        $art = $d['art'] ?? null;
        $stand = $d['stand'] ?? null;
        $bis = $d['bis'] ?? null;
        if (($art !== 'online' && $art !== 'offline') || !is_int($stand) || $stand < 0
            || ($art === 'offline' && (!is_int($bis) || $bis <= $jetzt || $bis > $jetzt + $this->g['offline_hoechstens_sekunden']))
            || ($art === 'online' && $bis !== null)) {
            throw new HttpFehler(400, 'ungueltige-anfrage');
        }
        $kopf = $this->pakete->kopf();
        if ($stand !== $kopf) {
            return Antwort::json(409, ['fehler' => 'nicht-aktuell', 'kopf' => $kopf]);
        }
        try {
            $r = $this->sperre->anfordern((string) $this->nutzer['name'], (string) $g['id'], $art, $art === 'offline' ? $bis : null, $stand, $kopf, $jetzt);
        } catch (HttpFehler $e) {
            if ($e->kennung === 'gesperrt-durch-anderen') {
                return Antwort::json(423, ['fehler' => $e->kennung, 'sperre' => $this->sperre->status($jetzt)]);
            }
            throw $e;
        }
        $this->schwaerzungen->protokoll($jetzt, 'sperre-genommen', (string) $g['id'], $this->nutzer['name'] . ' (' . $art . ')');
        return Antwort::json(201, $r + ['serverzeit' => $jetzt]);
    }

    private function sperreSignal(Anfrage $a, Inhalt $i, ?array $g, array $m, int $jetzt): Antwort
    {
        $marke = $this->json($i)['marke'] ?? null;
        if (!is_string($marke) || preg_match('/^[0-9a-f]{32}$/', $marke) !== 1) {
            throw new HttpFehler(400, 'ungueltige-anfrage');
        }
        if ($this->sperre->haelt($marke, (string) $this->nutzer['name'], (string) $g['id']) === null || !$this->sperre->signal($marke, $jetzt)) {
            throw new HttpFehler(409, 'sperre-verloren');
        }
        return Antwort::json(200, ['ok' => true, 'serverzeit' => $jetzt]);
    }

    private function sperreFreigeben(Anfrage $a, Inhalt $i, ?array $g, array $m, int $jetzt): Antwort
    {
        $marke = $this->json($i)['marke'] ?? null;
        if (!is_string($marke) || preg_match('/^[0-9a-f]{32}$/', $marke) !== 1) {
            throw new HttpFehler(400, 'ungueltige-anfrage');
        }
        $war = $this->sperre->haelt($marke, (string) $this->nutzer['name'], (string) $g['id']) !== null && $this->sperre->freigeben($marke);
        if ($war) {
            $this->schwaerzungen->protokoll($jetzt, 'sperre-frei', (string) $g['id'], (string) $this->nutzer['name']);
        }
        return Antwort::json(200, ['ok' => true, 'war' => $war]);
    }

    /** A user with write right lifts the lock (a holder who is gone). What he did becomes proposals. */
    private function sperreAufheben(Anfrage $a, Inhalt $i, ?array $g, array $m, int $jetzt): Antwort
    {
        $z = $this->sperre->aufheben((string) $this->nutzer['name'], $jetzt);
        if ($z === null) {
            throw new HttpFehler(404, 'keine-sperre');
        }
        $this->schwaerzungen->protokoll($jetzt, 'sperre-aufgehoben', (string) $g['id'], $this->nutzer['name'] . ' hob die Sperre von ' . $z['benutzer'] . ' auf (' . $z['art'] . ')');
        return Antwort::json(200, ['ok' => true, 'aufgehoben' => ['benutzer' => $z['benutzer'], 'art' => $z['art'], 'seit' => (int) $z['seit']]]);
    }

    /** The former holder of a lifted lock hands in his changes (mark of that lock in the header). */
    private function vorschlagAblegen(Anfrage $a, Inhalt $i, ?array $g, array $m, int $jetzt): Antwort
    {
        $marke = $a->kopf('x-sperrmarke');
        $alt = $marke !== null && preg_match('/^[0-9a-f]{32}$/', $marke) === 1 ? $this->sperre->aufgehobene($marke) : null;
        if ($alt === null || $alt['benutzer'] !== $this->nutzer['name'] || $alt['geraet'] !== $g['id']) {
            throw new HttpFehler(403, 'nicht-erlaubt');
        }
        $d = $this->json($i);
        $block = $d['block'] ?? null;
        $sig = $d['signatur'] ?? null;
        if (!is_string($block) || $block === '' || !is_string($sig) || preg_match('#^[A-Za-z0-9+/_=-]{1,1024}$#', $sig) !== 1) {
            throw new HttpFehler(400, 'ungueltige-anfrage');
        }
        $roh = strlen($block) > 4 * intdiv($this->g['paket_bytes'] + 2, 3) ? false : base64_decode($block, true);
        if ($roh === false || $roh === '') {
            throw new HttpFehler(strlen($block) > 4 * intdiv($this->g['paket_bytes'] + 2, 3) ? 413 : 400, strlen($block) > 4 * intdiv($this->g['paket_bytes'] + 2, 3) ? 'zu-gross' : 'ungueltige-anfrage');
        }
        $r = $this->vorschlaege->ablegen($block, strlen($roh), hash('sha256', $roh), (string) $this->nutzer['name'], (string) $g['id'], (int) $alt['epoche'], (int) $alt['basis_nr'], $sig, $jetzt);
        return Antwort::json($r['neu'] ? 201 : 200, $r);
    }

    private function vorschlaegeListe(Anfrage $a, ?Inhalt $i, ?array $g, array $m, int $jetzt): Antwort
    {
        $seit = $a->abfrage()['seit'] ?? '0';
        if (preg_match('/^[0-9]{1,15}$/', $seit) !== 1) {
            throw new HttpFehler(400, 'ungueltige-anfrage');
        }
        return Antwort::json(200, ['vorschlaege' => $this->vorschlaege->seit((int) $seit, $this->g['vorschlaege_je_abruf']), 'serverzeit' => $jetzt]);
    }

    private function vorschlagLoeschen(Anfrage $a, ?Inhalt $i, ?array $g, array $m, int $jetzt): Antwort
    {
        if (!$this->vorschlaege->loeschen((int) $m[0])) {
            throw new HttpFehler(404, 'nicht-gefunden');
        }
        return Antwort::json(200, ['ok' => true]);
    }
}
