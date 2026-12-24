<?php

declare(strict_types=1);

namespace Buergerverein\Server;

use PDO;

/**
 * Z6 „Schwärzen“ (decision 7): a deletion order names packages (to be replaced by redacted copies that lie
 * here as documents), documents and full states to delete. It is carried out only once two DIFFERENT
 * devices of two DIFFERENT users, both entitled to the page „Datenschutz“, signed exactly the same order
 * text. The server reads no content: it knows the devices' public keys and a rights extract (device →
 * user, Datenschutz yes/no) that a verwalter device sends from the club's stock. No waiting time; a repeat
 * of a carried-out order changes nothing, except that it finishes deletions that failed. An order counts as
 * carried out (`ausgefuehrt` in the answers) only once its files are gone. Every step is written to the
 * server's own log.
 */
final class Schwaerzungen
{
    public const FORMAT = 'bv-schwaerzung:1';
    public const SIGNATUR_KOPF = "bv-schwaerzung-signatur:1\n";
    private const HEX64 = '/^[0-9a-f]{64}$/';
    private const ID = '/^[0-9a-f]{32}$/';

    public function __construct(private PDO $pdo, private Dateiablage $ablage, private Geraete $geraete)
    {
    }

    // ------------------------------------------------------------ rights extract

    /**
     * Replaces the rights extract (from a verwalter device). Each entry: a device enrolled here, the user it
     * belongs to in the club's stock, whether that user may write the page „Datenschutz“.
     *
     * @param list<mixed> $eintraege
     */
    public function rechteauszugSetzen(array $eintraege, string $von, int $jetzt): int
    {
        if (count($eintraege) > 500) {
            throw new HttpFehler(400, 'ungueltige-anfrage');
        }
        $zeilen = [];
        foreach ($eintraege as $e) {
            if (!is_array($e) || array_keys($e) !== ['geraetId', 'benutzer', 'datenschutz']
                || !is_string($e['geraetId']) || preg_match(self::ID, $e['geraetId']) !== 1
                || !is_string($e['benutzer']) || $e['benutzer'] === '' || strlen($e['benutzer']) > 128
                || preg_match('/[\x00-\x1f\x7f]/', $e['benutzer']) === 1
                || !is_bool($e['datenschutz'])) {
                throw new HttpFehler(400, 'ungueltige-anfrage');
            }
            $zeilen[$e['geraetId']] = $e;
        }
        $this->pdo->beginTransaction();
        try {
            $this->pdo->exec('DELETE FROM rechteauszug');
            $st = $this->pdo->prepare('INSERT INTO rechteauszug (geraet, benutzer, datenschutz, gesetzt, von_geraet) VALUES (:g, :b, :d, :t, :v)');
            foreach ($zeilen as $e) {
                $st->execute([':g' => $e['geraetId'], ':b' => $e['benutzer'], ':d' => $e['datenschutz'] ? 1 : 0, ':t' => $jetzt, ':v' => $von]);
            }
            $this->pdo->commit();
        } catch (\Throwable $t) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $t;
        }
        $this->protokoll($jetzt, 'rechteauszug', $von, count($zeilen) . ' Geräte');
        return count($zeilen);
    }

    /** @return array{benutzer:string,datenschutz:bool}|null */
    private function auszug(string $geraet): ?array
    {
        $st = $this->pdo->prepare('SELECT benutzer, datenschutz FROM rechteauszug WHERE geraet = :g');
        $st->execute([':g' => $geraet]);
        $z = $st->fetch();
        return $z === false ? null : ['benutzer' => (string) $z['benutzer'], 'datenschutz' => (int) $z['datenschutz'] === 1];
    }

    // ------------------------------------------------------------ orders

    /**
     * Reads an order strictly (the same canonical form the devices make: keys sorted, lists sorted).
     *
     * @return array{verein:string,schwaerzung:string,eingang:int,pakete:list<array{nr:int,alt:string,neu:string,signatur:string}>,dokumente:list<string>,vollstaende:list<string>}
     */
    public static function auftragLesen(string $text): array
    {
        $d = json_decode($text, true, 8);
        $falsch = static fn (): HttpFehler => new HttpFehler(400, 'auftrag-ungueltig');
        if (!is_array($d) || array_is_list($d)) {
            throw $falsch();
        }
        $schluessel = array_keys($d);
        sort($schluessel);
        if ($schluessel !== ['dokumente', 'eingang', 'f', 'pakete', 'schwaerzung', 'verein', 'vollstaende']
            || $d['f'] !== self::FORMAT
            || !is_string($d['verein']) || preg_match('/^[A-Za-z0-9_-]{1,64}$/', $d['verein']) !== 1
            || !is_string($d['schwaerzung']) || preg_match('/^[A-Za-z0-9_-]{1,64}:[0-9]{1,16}$/', $d['schwaerzung']) !== 1
            || !is_int($d['eingang']) || $d['eingang'] < 1
            || !is_array($d['pakete']) || !array_is_list($d['pakete']) || count($d['pakete']) > 2000
            || !is_array($d['dokumente']) || !array_is_list($d['dokumente']) || count($d['dokumente']) > 5000
            || !is_array($d['vollstaende']) || !array_is_list($d['vollstaende']) || count($d['vollstaende']) > 400) {
            throw $falsch();
        }
        $nummern = [];
        foreach ($d['pakete'] as $p) {
            if (!is_array($p) || array_is_list($p)) {
                throw $falsch();
            }
            $k = array_keys($p);
            sort($k);
            if ($k !== ['alt', 'neu', 'nr', 'signatur'] || !is_int($p['nr']) || $p['nr'] < 1
                || !is_string($p['alt']) || preg_match(self::HEX64, $p['alt']) !== 1
                || !is_string($p['neu']) || preg_match(self::HEX64, $p['neu']) !== 1
                || !is_string($p['signatur']) || preg_match('/^[A-Za-z0-9_-]{1,200}$/', $p['signatur']) !== 1
                || isset($nummern[$p['nr']])) {
                throw $falsch();
            }
            $nummern[$p['nr']] = true;
        }
        foreach ($d['dokumente'] as $k) {
            if (!is_string($k) || preg_match(self::HEX64, $k) !== 1) {
                throw $falsch();
            }
        }
        foreach ($d['vollstaende'] as $v) {
            if (!is_string($v) || !Dateiablage::datumPruefen($v)) {
                throw $falsch();
            }
        }
        return $d;
    }

    /**
     * A device signs an order (new, or the second signature of a waiting one). Its signature is checked with
     * the key the server holds; the device must be in the rights extract with „Datenschutz“. Once two devices
     * of two users signed, the order is carried out at once.
     *
     * @param array<string,mixed> $geraet the signing device's row
     * @return array<string,mixed>
     */
    public function signieren(string $text, string $signatur, array $geraet, int $grenzePaket, int $jetzt): array
    {
        $a = self::auftragLesen($text);
        $id = hash('sha256', $text);
        $sig = Pruefer::signaturBytes($signatur);
        if ($sig === null || !Pruefer::pruefen((string) $geraet['schluessel'], self::SIGNATUR_KOPF . $id, $sig)) {
            throw new HttpFehler(400, 'signatur-falsch');
        }
        $recht = $this->auszug((string) $geraet['id']);
        if ($recht === null || !$recht['datenschutz']) {
            throw new HttpFehler(403, 'nicht-berechtigt');
        }
        $vorhanden = $this->zeile($id);
        if ($vorhanden === null) {
            try {
                $this->pdo->prepare('INSERT INTO schwaerzungen (id, auftrag, erstellt, von_geraet) VALUES (:id, :a, :t, :g)')
                    ->execute([':id' => $id, ':a' => $text, ':t' => $jetzt, ':g' => $geraet['id']]);
                $this->protokoll($jetzt, 'schwaerzung-auftrag', (string) $geraet['id'], $id . ' (' . $a['schwaerzung'] . ')');
            } catch (\PDOException $e) {
                if (!Datenbank::istDoppelt($e)) {
                    throw $e;
                }
            }
        }
        $stand = $this->zeile($id);
        if ($stand['ausgefuehrt'] !== null) {
            if ($stand['dateien_geloescht'] === null) {
                $this->dateienLoeschen($id, $jetzt);
            }
        } else {
            try {
                $this->pdo->prepare('INSERT INTO schwaerzung_signaturen (id, geraet, benutzer, signatur, am) VALUES (:id, :g, :b, :s, :t)')
                    ->execute([':id' => $id, ':g' => $geraet['id'], ':b' => $recht['benutzer'], ':s' => $signatur, ':t' => $jetzt]);
                $this->protokoll($jetzt, 'schwaerzung-signatur', (string) $geraet['id'], $id);
            } catch (\PDOException $e) {
                if (!Datenbank::istDoppelt($e)) {
                    throw $e;
                }
            }
            $this->ausfuehrenWennBereit($id, $a, $grenzePaket, $jetzt);
        }
        return $this->ansicht($this->zeile($id));
    }

    /** @param array<string,mixed> $a */
    private function ausfuehrenWennBereit(string $id, array $a, int $grenzePaket, int $jetzt): void
    {
        // two different devices of two different users, both entitled NOW, both signatures valid
        $st = $this->pdo->prepare('SELECT geraet, signatur FROM schwaerzung_signaturen WHERE id = :id ORDER BY am ASC, geraet ASC');
        $st->execute([':id' => $id]);
        $gueltig = [];
        foreach ($st->fetchAll() as $z) {
            $g = $this->geraete->finden((string) $z['geraet']);
            $recht = $this->auszug((string) $z['geraet']);
            $sig = Pruefer::signaturBytes((string) $z['signatur']);
            if ($g === null || (int) $g['gesperrt'] === 1 || $recht === null || !$recht['datenschutz'] || $sig === null
                || !Pruefer::pruefen((string) $g['schluessel'], self::SIGNATUR_KOPF . $id, $sig)) {
                continue;
            }
            $gueltig[(string) $z['geraet']] = $recht['benutzer'];
        }
        if (count($gueltig) < 2 || count(array_unique(array_values($gueltig))) < 2) {
            return;
        }
        // every redacted copy must lie here first; the packages must still be the named ones (or already replaced)
        $ersatz = [];
        foreach ($a['pakete'] as $p) {
            $pfad = $this->ablage->dokumentPfad($p['neu']);
            $zeile = $this->paket($p['nr']);
            if ($zeile === null) {
                throw new HttpFehler(422, 'paket-unbekannt');
            }
            if ($zeile['kennung'] === $p['neu']) {
                continue;
            }
            if ($zeile['kennung'] !== $p['alt']) {
                throw new HttpFehler(422, 'paket-anders');
            }
            if (!is_file($pfad)) {
                throw new HttpFehler(422, 'kopie-fehlt');
            }
            $bytes = (string) file_get_contents($pfad);
            if (hash('sha256', $bytes) !== $p['neu'] || $bytes === '' || strlen($bytes) > $grenzePaket) {
                throw new HttpFehler(422, 'kopie-fehlt');
            }
            $ersatz[] = [$p, $bytes];
        }
        // the copies' package signatures are the ordering device's: it becomes the sender of the copies
        $erster = (string) $this->zeile($id)['von_geraet'];
        $this->pdo->beginTransaction();
        try {
            $up = $this->pdo->prepare('UPDATE pakete SET kennung = :neu, block = :b, signatur = :s, groesse = :gr, geraet = :g WHERE nr = :nr AND kennung = :alt');
            $grab = $this->pdo->prepare('INSERT INTO entfernte_pakete (kennung, nr, am) VALUES (:k, :nr, :t)');
            foreach ($ersatz as [$p, $bytes]) {
                $up->execute([':neu' => $p['neu'], ':b' => base64_encode($bytes), ':s' => $p['signatur'], ':gr' => strlen($bytes), ':g' => $erster, ':nr' => $p['nr'], ':alt' => $p['alt']]);
                if ($up->rowCount() !== 1) {
                    throw new HttpFehler(422, 'paket-anders');
                }
                try {
                    $grab->execute([':k' => $p['alt'], ':nr' => $p['nr'], ':t' => $jetzt]);
                } catch (\PDOException $e) {
                    if (!Datenbank::istDoppelt($e)) {
                        throw $e;
                    }
                }
            }
            // counted before anything goes, so the numbers hold however many attempts the files take
            $ergebnis = [
                'pakete' => count($ersatz),
                'dokumente' => count(array_filter($a['dokumente'], fn (string $k): bool => $this->ablage->dokumentZeile($k) !== null)),
                'vollstaende' => count(array_filter($a['vollstaende'], fn (string $v): bool => $this->ablage->vollstandZeile($v) !== null)),
            ];
            $this->pdo->prepare('UPDATE schwaerzungen SET ausgefuehrt = :t, ergebnis = :e WHERE id = :id AND ausgefuehrt IS NULL')
                ->execute([':t' => $jetzt, ':e' => json_encode($ergebnis), ':id' => $id]);
            $this->pdo->commit();
        } catch (\Throwable $t) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $t;
        }
        // files after the database
        $this->dateienLoeschen($id, $jetzt, true);
    }

    /**
     * Deletes the files a carried-out order names: the redacted copies (now inside the packages), the
     * documents and the full states. Every one is tried; only when all went is the order marked as done, so
     * a later call finishes the rest. A full state laid after the order was carried out (same date) stays.
     * Times are whole seconds: in a later call (`$sofort` false) a full state of the very second the order
     * was carried out stays too, as it may be the redacted one laid right after it.
     */
    private function dateienLoeschen(string $id, int $jetzt, bool $sofort = false): void
    {
        $z = $this->zeile($id);
        $a = self::auftragLesen((string) $z['auftrag']);
        $am = (int) $z['ausgefuehrt'];
        $fehler = null;
        $versuchen = static function (callable $f) use (&$fehler): void {
            try {
                $f();
            } catch (\Throwable $t) {
                $fehler = $t;
            }
        };
        foreach (array_merge(array_column($a['pakete'], 'neu'), $a['dokumente']) as $k) {
            $versuchen(fn () => $this->ablage->dokumentLoeschen($k));
        }
        foreach ($a['vollstaende'] as $v) {
            $versuchen(function () use ($v, $am, $sofort): void {
                $voll = $this->ablage->vollstandZeile($v);
                $angelegt = (int) ($voll['angelegt'] ?? 0);
                if ($voll === null || $angelegt < $am || ($sofort && $angelegt === $am)) {
                    $this->ablage->vollstandLoeschen($v);
                }
            });
        }
        if ($fehler !== null) {
            throw $fehler;
        }
        $up = $this->pdo->prepare('UPDATE schwaerzungen SET dateien_geloescht = :t WHERE id = :id AND dateien_geloescht IS NULL');
        $up->execute([':t' => $jetzt, ':id' => $id]);
        if ($up->rowCount() === 1) {
            $this->protokoll($jetzt, 'schwaerzung-ausgefuehrt', (string) $z['von_geraet'], $id . ' ' . $z['ergebnis']);
        }
    }

    /** Was this package id removed by an order? Then its number (a re-upload of the old bytes is not stored again). */
    public function entfernt(string $kennung): ?int
    {
        $st = $this->pdo->prepare('SELECT nr FROM entfernte_pakete WHERE kennung = :k');
        $st->execute([':k' => $kennung]);
        $n = $st->fetchColumn();
        return $n === false ? null : (int) $n;
    }

    /** @return list<array<string,mixed>> newest first, at most 50 */
    public function liste(int $jetzt): array
    {
        // the devices send no repeat of a carried-out order, so open deletions are finished here too
        foreach ($this->pdo->query('SELECT id FROM schwaerzungen WHERE ausgefuehrt IS NOT NULL AND dateien_geloescht IS NULL')->fetchAll(PDO::FETCH_COLUMN) as $id) {
            try {
                $this->dateienLoeschen((string) $id, $jetzt);
            } catch (\Throwable $t) {
                error_log('bv-server: deletion order: ' . $t->getMessage());
            }
        }
        $l = [];
        foreach ($this->pdo->query('SELECT * FROM schwaerzungen ORDER BY erstellt DESC, id ASC LIMIT 50')->fetchAll() as $z) {
            $l[] = $this->ansicht($z);
        }
        return $l;
    }

    /** @return list<array<string,mixed>> the newest entries of the server's own log */
    public function protokollListe(int $anzahl = 100): array
    {
        $st = $this->pdo->prepare('SELECT zeit, art, geraet, text FROM server_protokoll ORDER BY zeit DESC, id DESC LIMIT :n');
        $st->bindValue(':n', $anzahl, PDO::PARAM_INT);
        $st->execute();
        return array_map(static fn (array $z): array => ['zeit' => (int) $z['zeit'], 'art' => $z['art'], 'geraet' => $z['geraet'], 'text' => $z['text']], $st->fetchAll());
    }

    /** @return array<string,mixed>|null */
    private function zeile(string $id): ?array
    {
        $st = $this->pdo->prepare('SELECT * FROM schwaerzungen WHERE id = :id');
        $st->execute([':id' => $id]);
        $z = $st->fetch();
        return $z === false ? null : $z;
    }

    /** @return array<string,mixed>|null */
    private function paket(int $nr): ?array
    {
        $st = $this->pdo->prepare('SELECT nr, kennung FROM pakete WHERE nr = :nr');
        $st->execute([':nr' => $nr]);
        $z = $st->fetch();
        return $z === false ? null : $z;
    }

    /** @param array<string,mixed> $z @return array<string,mixed> */
    private function ansicht(array $z): array
    {
        $st = $this->pdo->prepare('SELECT geraet, benutzer, am FROM schwaerzung_signaturen WHERE id = :id ORDER BY am ASC, geraet ASC');
        $st->execute([':id' => $z['id']]);
        return [
            'id' => $z['id'],
            'auftrag' => $z['auftrag'],
            'erstellt' => (int) $z['erstellt'],
            'vonGeraet' => $z['von_geraet'],
            'ausgefuehrt' => $z['dateien_geloescht'] === null ? null : (int) $z['ausgefuehrt'],
            'ergebnis' => $z['ergebnis'] === null ? null : json_decode((string) $z['ergebnis'], true),
            'signaturen' => array_map(static fn (array $s): array => ['geraet' => $s['geraet'], 'benutzer' => $s['benutzer'], 'am' => (int) $s['am']], $st->fetchAll()),
        ];
    }

    public function protokoll(int $jetzt, string $art, ?string $geraet, string $text): void
    {
        $this->pdo->prepare('INSERT INTO server_protokoll (id, zeit, art, geraet, text) VALUES (:id, :z, :a, :g, :t)')
            ->execute([':id' => bin2hex(random_bytes(16)), ':z' => $jetzt, ':a' => $art, ':g' => $geraet, ':t' => substr($text, 0, 500)]);
    }
}
