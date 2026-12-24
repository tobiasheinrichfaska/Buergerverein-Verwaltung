<?php

declare(strict_types=1);

namespace Buergerverein\Server;

use PDO;
use Throwable;

/**
 * Numbered schema migrations. The list in `liste()` is the only place that defines the schema; the database
 * remembers the applied versions in `schema_version`. To change the schema add the next number, never edit an
 * applied one (see server/README.md). Every migration must be idempotent: on MySQL/MariaDB DDL cannot be rolled
 * back, and two requests may start at once.
 */
final class Migrationen
{
    /** @return array<int,array{name:string,aufruf:callable(PDO):void}> ordered by version */
    public static function liste(): array
    {
        return [
            1 => ['name' => 'Grundschema (alle Tabellen, Zaehler)', 'aufruf' => self::m1(...)],
            2 => ['name' => 'vollstaende.bis_nr nachziehen', 'aufruf' => self::m2(...)],
            3 => ['name' => 'schwaerzungen.dateien_geloescht', 'aufruf' => self::m3(...)],
        ];
    }

    /** @param ?array<int,array{name:string,aufruf:callable(PDO):void}> $liste */
    public static function sollVersion(?array $liste = null): int
    {
        return (int) max(array_keys($liste ?? self::liste()));
    }

    /** Highest applied version; 0 if the table does not exist yet or is empty. One cheap query. */
    public static function aktuelleVersion(PDO $pdo): int
    {
        try {
            return (int) $pdo->query('SELECT MAX(version) FROM schema_version')->fetchColumn();
        } catch (\PDOException) {
            return 0;
        }
    }

    /** For every request: migrates only if the database is behind. True if it had to migrate. */
    public static function migrierenWennNoetig(PDO $pdo, ?array $liste = null): bool
    {
        if (self::aktuelleVersion($pdo) >= self::sollVersion($liste)) {
            return false;
        }
        self::migrieren($pdo, $liste);
        return true;
    }

    /**
     * Applies every missing migration in order. On SQLite each runs in a transaction together with its entry in
     * `schema_version` (all or nothing). On MySQL/MariaDB DDL commits implicitly, so there the entry is written only
     * after success and the migration is idempotent; a named lock keeps two requests from migrating at once.
     * If a migration fails but another request has registered it meanwhile, that counts as done.
     *
     * @param ?array<int,array{name:string,aufruf:callable(PDO):void}> $liste
     */
    public static function migrieren(PDO $pdo, ?array $liste = null): void
    {
        $liste ??= self::liste();
        ksort($liste);
        $pdo->exec(
            'CREATE TABLE IF NOT EXISTS schema_version (
                version INTEGER NOT NULL PRIMARY KEY,
                name VARCHAR(100) NOT NULL,
                angewendet BIGINT NOT NULL
            )' . (self::istMysql($pdo) ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : '')
        );
        $gesperrt = self::istMysql($pdo) && (int) $pdo->query("SELECT GET_LOCK('bv_schema_migration', 15)")->fetchColumn() === 1;
        try {
            foreach ($liste as $version => $m) {
                if (!self::eingetragen($pdo, $version)) {
                    self::schritt($pdo, $version, $m);
                }
            }
        } finally {
            if ($gesperrt) {
                $pdo->query("SELECT RELEASE_LOCK('bv_schema_migration')")->fetchColumn();
            }
        }
    }

    /** @param array{name:string,aufruf:callable(PDO):void} $m */
    private static function schritt(PDO $pdo, int $version, array $m): void
    {
        $transaktion = !self::istMysql($pdo);
        try {
            if ($transaktion) {
                $pdo->beginTransaction();
            }
            ($m['aufruf'])($pdo);
            $pdo->prepare('INSERT INTO schema_version (version, name, angewendet) VALUES (:v, :n, :a)')
                ->execute([':v' => $version, ':n' => $m['name'], ':a' => time()]);
            if ($transaktion) {
                $pdo->commit();
            }
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            if (self::eingetragen($pdo, $version)) {
                return; // a concurrent request got there first
            }
            throw $e;
        }
    }

    private static function eingetragen(PDO $pdo, int $version): bool
    {
        $st = $pdo->prepare('SELECT 1 FROM schema_version WHERE version = :v');
        $st->execute([':v' => $version]);
        return $st->fetchColumn() !== false;
    }

    private static function istMysql(PDO $pdo): bool
    {
        return $pdo->getAttribute(PDO::ATTR_DRIVER_NAME) === 'mysql';
    }

    /** State of the installations made before versioning (marker file `.schema-3`): all tables and counters. */
    private static function m1(PDO $pdo): void
    {
        $mysql = self::istMysql($pdo);
        $gross = $mysql ? 'LONGTEXT' : 'TEXT';
        $motor = $mysql ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : '';
        $tabellen = [
            "CREATE TABLE IF NOT EXISTS geraete (
                id VARCHAR(32) NOT NULL PRIMARY KEY,
                schluessel VARCHAR(255) NOT NULL,
                pruefcode VARCHAR(64) NOT NULL,
                bezeichnung VARCHAR(190) NOT NULL DEFAULT '',
                verwalter INTEGER NOT NULL DEFAULT 0,
                gesperrt INTEGER NOT NULL DEFAULT 0,
                gesperrt_am BIGINT NULL,
                zaehler BIGINT NOT NULL DEFAULT 0,
                angemeldet BIGINT NOT NULL,
                letzter_kontakt BIGINT NOT NULL
            )$motor",
            "CREATE TABLE IF NOT EXISTS einladungen (
                code_hash VARCHAR(64) NOT NULL PRIMARY KEY,
                erstellt BIGINT NOT NULL,
                gueltig_bis BIGINT NOT NULL,
                verwalter INTEGER NOT NULL DEFAULT 0,
                von_geraet VARCHAR(32) NULL,
                benutzt_am BIGINT NULL,
                geraet VARCHAR(32) NULL
            )$motor",
            "CREATE TABLE IF NOT EXISTS zaehler (
                name VARCHAR(32) NOT NULL PRIMARY KEY,
                wert BIGINT NOT NULL
            )$motor",
            "CREATE TABLE IF NOT EXISTS pakete (
                nr BIGINT NOT NULL PRIMARY KEY,
                kennung VARCHAR(64) NOT NULL,
                geraet VARCHAR(32) NOT NULL,
                block $gross NOT NULL,
                signatur VARCHAR(1024) NOT NULL,
                groesse INTEGER NOT NULL,
                angelegt BIGINT NOT NULL,
                UNIQUE (kennung)
            )$motor",
            "CREATE TABLE IF NOT EXISTS dokumente (
                kennung VARCHAR(64) NOT NULL PRIMARY KEY,
                groesse BIGINT NOT NULL,
                geraet VARCHAR(32) NOT NULL,
                angelegt BIGINT NOT NULL
            )$motor",
            "CREATE TABLE IF NOT EXISTS vollstaende (
                id VARCHAR(10) NOT NULL PRIMARY KEY,
                groesse BIGINT NOT NULL,
                sha256 VARCHAR(64) NOT NULL,
                geraet VARCHAR(32) NOT NULL,
                angelegt BIGINT NOT NULL,
                bis_nr BIGINT NULL
            )$motor",
            // F': users with a read and a write right; the login secret is derived on the device (the server
            // never sees the passphrase), `bund` is the user's wrapped data key, opaque to the server
            "CREATE TABLE IF NOT EXISTS benutzer (
                name VARCHAR(64) NOT NULL PRIMARY KEY,
                auth_hash VARCHAR(255) NOT NULL,
                lesen INTEGER NOT NULL DEFAULT 1,
                schreiben INTEGER NOT NULL DEFAULT 0,
                bund $gross NOT NULL,
                angelegt BIGINT NOT NULL,
                letzte_anmeldung BIGINT NULL
            )$motor",
            "CREATE TABLE IF NOT EXISTS sitzungen (
                token_hash VARCHAR(64) NOT NULL PRIMARY KEY,
                benutzer VARCHAR(64) NOT NULL,
                geraet VARCHAR(32) NOT NULL,
                erstellt BIGINT NOT NULL,
                gueltig_bis BIGINT NOT NULL
            )$motor",
            // F': the one write lock of the whole app (row id 1 while held). `art` online (contact signals,
            // free for others 5 minutes after the last one) or offline (kept until given back or lifted)
            "CREATE TABLE IF NOT EXISTS schreibsperre (
                id INTEGER NOT NULL PRIMARY KEY,
                art VARCHAR(10) NOT NULL,
                benutzer VARCHAR(64) NOT NULL,
                geraet VARCHAR(32) NOT NULL,
                marke VARCHAR(32) NOT NULL,
                epoche BIGINT NOT NULL,
                seit BIGINT NOT NULL,
                letzter_kontakt BIGINT NOT NULL,
                bis BIGINT NULL,
                basis_nr BIGINT NOT NULL
            )$motor",
            // F': locks that were lifted by someone else; their holder may still hand in his changes as proposals
            "CREATE TABLE IF NOT EXISTS aufgehobene_sperren (
                marke VARCHAR(32) NOT NULL PRIMARY KEY,
                epoche BIGINT NOT NULL,
                art VARCHAR(10) NOT NULL,
                benutzer VARCHAR(64) NOT NULL,
                geraet VARCHAR(32) NOT NULL,
                basis_nr BIGINT NOT NULL,
                aufgehoben BIGINT NOT NULL,
                von_benutzer VARCHAR(64) NOT NULL
            )$motor",
            // F': changes of a lifted lock, kept as sealed blocks until a user with write right has dealt with them
            "CREATE TABLE IF NOT EXISTS vorschlaege (
                nr BIGINT NOT NULL PRIMARY KEY,
                kennung VARCHAR(64) NOT NULL,
                benutzer VARCHAR(64) NOT NULL,
                geraet VARCHAR(32) NOT NULL,
                epoche BIGINT NOT NULL,
                basis_nr BIGINT NOT NULL,
                block $gross NOT NULL,
                signatur VARCHAR(1024) NOT NULL,
                groesse INTEGER NOT NULL,
                angelegt BIGINT NOT NULL,
                UNIQUE (kennung)
            )$motor",
            // Z6: rights extract (device -> user, may write the page „Datenschutz“), set by a verwalter device
            "CREATE TABLE IF NOT EXISTS rechteauszug (
                geraet VARCHAR(32) NOT NULL PRIMARY KEY,
                benutzer VARCHAR(128) NOT NULL,
                datenschutz INTEGER NOT NULL DEFAULT 0,
                gesetzt BIGINT NOT NULL,
                von_geraet VARCHAR(32) NOT NULL
            )$motor",
            // Z6: deletion orders and their signatures (two devices of two users)
            "CREATE TABLE IF NOT EXISTS schwaerzungen (
                id VARCHAR(64) NOT NULL PRIMARY KEY,
                auftrag $gross NOT NULL,
                erstellt BIGINT NOT NULL,
                von_geraet VARCHAR(32) NOT NULL,
                ausgefuehrt BIGINT NULL,
                ergebnis TEXT NULL
            )$motor",
            "CREATE TABLE IF NOT EXISTS schwaerzung_signaturen (
                id VARCHAR(64) NOT NULL,
                geraet VARCHAR(32) NOT NULL,
                benutzer VARCHAR(128) NOT NULL,
                signatur VARCHAR(256) NOT NULL,
                am BIGINT NOT NULL,
                PRIMARY KEY (id, geraet)
            )$motor",
            // Z6: ids of packages an order replaced (a re-upload of the old bytes gets the old number back)
            "CREATE TABLE IF NOT EXISTS entfernte_pakete (
                kennung VARCHAR(64) NOT NULL PRIMARY KEY,
                nr BIGINT NOT NULL,
                am BIGINT NOT NULL
            )$motor",
            // the server's own log (rights extract, orders, signatures, deletions)
            "CREATE TABLE IF NOT EXISTS server_protokoll (
                id VARCHAR(32) NOT NULL PRIMARY KEY,
                zeit BIGINT NOT NULL,
                art VARCHAR(40) NOT NULL,
                geraet VARCHAR(32) NULL,
                text VARCHAR(500) NOT NULL
            )$motor",
            "CREATE TABLE IF NOT EXISTS ratenbegrenzung (
                schluessel VARCHAR(80) NOT NULL,
                fenster BIGINT NOT NULL,
                anzahl INTEGER NOT NULL,
                PRIMARY KEY (schluessel, fenster)
            )$motor",
        ];
        foreach ($tabellen as $sql) {
            $pdo->exec($sql);
        }
        foreach (['pakete', 'sperre', 'vorschlaege'] as $zaehler) {
            $st = $pdo->prepare('SELECT 1 FROM zaehler WHERE name = :n');
            $st->execute([':n' => $zaehler]);
            if ($st->fetchColumn() === false) {
                try {
                    $pdo->prepare('INSERT INTO zaehler (name, wert) VALUES (:n, 0)')->execute([':n' => $zaehler]);
                } catch (\PDOException $e) {
                    if (!Datenbank::istDoppelt($e)) {
                        throw $e;
                    }
                }
            }
        }
    }

    /** A database made before F' has no column `bis_nr` in `vollstaende`. */
    private static function m2(PDO $pdo): void
    {
        if (!self::spalteDa($pdo, 'vollstaende', 'bis_nr')) {
            $pdo->exec('ALTER TABLE vollstaende ADD COLUMN bis_nr BIGINT NULL');
        }
    }

    /**
     * When the files named by a deletion order were gone. Installations with the marker file `.schema-4` have the
     * column already. Orders carried out before it are checked once more: whatever went already stays gone, and a
     * full state not older than the order stays (`Schwaerzungen::dateienLoeschen`).
     */
    private static function m3(PDO $pdo): void
    {
        if (!self::spalteDa($pdo, 'schwaerzungen', 'dateien_geloescht')) {
            $pdo->exec('ALTER TABLE schwaerzungen ADD COLUMN dateien_geloescht BIGINT NULL');
        }
    }

    private static function spalteDa(PDO $pdo, string $tabelle, string $spalte): bool
    {
        if ($pdo->getAttribute(PDO::ATTR_DRIVER_NAME) === 'sqlite') {
            foreach ($pdo->query('PRAGMA table_info(' . $tabelle . ')')->fetchAll() as $z) {
                if ($z['name'] === $spalte) {
                    return true;
                }
            }
            return false;
        }
        $st = $pdo->prepare('SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = :t AND column_name = :c');
        $st->execute([':t' => $tabelle, ':c' => $spalte]);
        return $st->fetchColumn() !== false;
    }
}
