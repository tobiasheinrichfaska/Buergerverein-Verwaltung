<?php

declare(strict_types=1);

namespace Buergerverein\Server;

use PDO;

/**
 * Documents (named by their SHA-256) and snapshots (named by their date). The bytes are encrypted blocks
 * the server cannot read. Files live outside the document root; every path is built from a validated
 * hex id or a validated date, never from request text.
 */
final class Dateiablage
{
    public function __construct(private PDO $pdo, private string $wurzel)
    {
    }

    // ---- documents ----

    public function dokumentPfad(string $kennung): string
    {
        self::pruefeHex($kennung);
        return $this->wurzel . '/dokumente/' . substr($kennung, 0, 2) . '/' . $kennung;
    }

    /** @return array{groesse:int,neu:bool} */
    public function dokumentAblegen(string $kennung, Inhalt $inhalt, string $geraet, int $jetzt): array
    {
        if ($inhalt->groesse === 0) {
            throw new HttpFehler(400, 'leer');
        }
        if ($inhalt->sha256 !== $kennung) {
            throw new HttpFehler(422, 'pruefsumme-falsch');
        }
        $pfad = $this->dokumentPfad($kennung);
        $zeile = $this->dokumentZeile($kennung);
        // a file of another size was cut off (full disk): write it again
        if ($zeile !== null && is_file($pfad) && filesize($pfad) === $inhalt->groesse) {
            return ['groesse' => (int) $zeile['groesse'], 'neu' => false];
        }
        $this->atomischSchreiben($inhalt, $pfad);
        try {
            $this->pdo->prepare('INSERT INTO dokumente (kennung, groesse, geraet, angelegt) VALUES (:k, :g, :v, :t)')
                ->execute([':k' => $kennung, ':g' => $inhalt->groesse, ':v' => $geraet, ':t' => $jetzt]);
        } catch (\PDOException $e) {
            if (!Datenbank::istDoppelt($e)) {
                throw $e;
            }
        }
        return ['groesse' => $inhalt->groesse, 'neu' => $zeile === null];
    }

    /** Stored bytes of all documents and full states. */
    public function gesamtBytes(): int
    {
        $summe = 0;
        foreach (['dokumente', 'vollstaende'] as $tabelle) {
            $summe += (int) $this->pdo->query('SELECT COALESCE(SUM(groesse), 0) FROM ' . $tabelle)->fetchColumn();
        }
        return $summe;
    }

    /** @return array<string,mixed>|null */
    public function dokumentZeile(string $kennung): ?array
    {
        $st = $this->pdo->prepare('SELECT * FROM dokumente WHERE kennung = :k');
        $st->execute([':k' => $kennung]);
        $z = $st->fetch();
        return $z === false ? null : $z;
    }

    public function dokumentLoeschen(string $kennung): bool
    {
        $pfad = $this->dokumentPfad($kennung);
        $zeile = $this->dokumentZeile($kennung);
        if ($zeile === null && !is_file($pfad)) {
            return false;
        }
        self::dateiLoeschen($pfad);
        $this->pdo->prepare('DELETE FROM dokumente WHERE kennung = :k')->execute([':k' => $kennung]);
        return true;
    }

    // ---- snapshots ----

    public static function datumPruefen(string $id): bool
    {
        return preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $id, $m) === 1 && checkdate((int) $m[2], (int) $m[3], (int) $m[1]);
    }

    public function vollstandPfad(string $id): string
    {
        if (!self::datumPruefen($id)) {
            throw new \InvalidArgumentException('date');
        }
        return $this->wurzel . '/vollstaende/' . $id . '.bin';
    }

    /** @return array{groesse:int,sha256:string,neu:bool} */
    public function vollstandAblegen(string $id, Inhalt $inhalt, string $geraet, int $jetzt, ?int $bisNr = null): array
    {
        if ($inhalt->groesse === 0) {
            throw new HttpFehler(400, 'leer');
        }
        $pfad = $this->vollstandPfad($id);
        $neu = $this->vollstandZeile($id) === null;
        $this->atomischSchreiben($inhalt, $pfad);
        $werte = [':g' => $inhalt->groesse, ':h' => $inhalt->sha256, ':v' => $geraet, ':t' => $jetzt, ':b' => $bisNr, ':id' => $id];
        if (!$neu) {
            $this->pdo->prepare('UPDATE vollstaende SET groesse = :g, sha256 = :h, geraet = :v, angelegt = :t, bis_nr = :b WHERE id = :id')->execute($werte);
        } else {
            try {
                $this->pdo->prepare('INSERT INTO vollstaende (id, groesse, sha256, geraet, angelegt, bis_nr) VALUES (:id, :g, :h, :v, :t, :b)')->execute($werte);
            } catch (\PDOException $e) {
                if (!Datenbank::istDoppelt($e)) {
                    throw $e;
                }
                $this->pdo->prepare('UPDATE vollstaende SET groesse = :g, sha256 = :h, geraet = :v, angelegt = :t, bis_nr = :b WHERE id = :id')->execute($werte);
            }
        }
        return ['groesse' => $inhalt->groesse, 'sha256' => $inhalt->sha256, 'neu' => $neu];
    }

    /** @return array<string,mixed>|null */
    public function vollstandZeile(string $id): ?array
    {
        $st = $this->pdo->prepare('SELECT * FROM vollstaende WHERE id = :id');
        $st->execute([':id' => $id]);
        $z = $st->fetch();
        return $z === false ? null : $z;
    }

    /** Deletes a full state (file and row); `false` when there is none. */
    public function vollstandLoeschen(string $id): bool
    {
        if (!self::datumPruefen($id)) {
            return false;
        }
        $pfad = $this->vollstandPfad($id);
        $zeile = $this->vollstandZeile($id);
        if ($zeile === null && !is_file($pfad)) {
            return false;
        }
        self::dateiLoeschen($pfad);
        $this->pdo->prepare('DELETE FROM vollstaende WHERE id = :id')->execute([':id' => $id]);
        return true;
    }

    /** @return list<array<string,mixed>> */
    public function vollstaende(): array
    {
        return $this->pdo->query('SELECT id, groesse, sha256, geraet, angelegt, bis_nr FROM vollstaende ORDER BY id DESC')->fetchAll();
    }

    // ---- helpers ----

    /** Creates the storage folder (if needed) and puts a `.htaccess` into it that denies all web access. */
    public static function speicherSchuetzen(string $wurzel): void
    {
        if (!is_dir($wurzel) && !@mkdir($wurzel, 0700, true) && !is_dir($wurzel)) {
            return;
        }
        $datei = $wurzel . '/.htaccess';
        if (!is_file($datei)) {
            @file_put_contents(
                $datei,
                "# Nothing in here is for the web.\n<IfModule mod_authz_core.c>\nRequire all denied\n</IfModule>\n"
                . "<IfModule !mod_authz_core.c>\nDeny from all\n</IfModule>\n",
            );
        }
    }

    private function atomischSchreiben(Inhalt $inhalt, string $ziel): void
    {
        self::speicherSchuetzen($this->wurzel);
        $ordner = dirname($ziel);
        if (!is_dir($ordner) && !mkdir($ordner, 0700, true) && !is_dir($ordner)) {
            throw new \RuntimeException('cannot create folder');
        }
        $tmp = $ordner . '/.tmp-' . bin2hex(random_bytes(8));
        try {
            $inhalt->inDatei($tmp);
            if (!rename($tmp, $ziel)) {
                throw new \RuntimeException('cannot move file');
            }
        } finally {
            if (is_file($tmp)) {
                unlink($tmp);
            }
        }
    }

    /** Removes a file if there is one; throws when it stays, so no row is dropped for bytes still here. */
    private static function dateiLoeschen(string $pfad): void
    {
        if (is_file($pfad) && !@unlink($pfad)) {
            clearstatcache();
            if (is_file($pfad)) {
                throw new \RuntimeException('cannot delete file');
            }
        }
    }

    private static function pruefeHex(string $kennung): void
    {
        if (preg_match('/^[0-9a-f]{64}$/', $kennung) !== 1) {
            throw new \InvalidArgumentException('id');
        }
    }
}
