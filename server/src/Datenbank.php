<?php

declare(strict_types=1);

namespace Buergerverein\Server;

use PDO;

/** Connection and schema. Plain portable SQL (SQLite for development and tests, MySQL/MariaDB on a web space). */
final class Datenbank
{
    /** @param array{dsn:string,benutzer?:?string,passwort?:?string} $konfig */
    public static function verbinden(array $konfig): PDO
    {
        $optionen = [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ];
        if (str_starts_with($konfig['dsn'], 'mysql:')) {
            // SRV-8: MySQL's rowCount() counts only changed rows by default; an UPDATE that writes the same value
            // (a contact signal in the same second) would look like "nothing matched". Count matched rows instead.
            $optionen[PDO::MYSQL_ATTR_FOUND_ROWS] = true;
        }
        $pdo = new PDO($konfig['dsn'], $konfig['benutzer'] ?? null, $konfig['passwort'] ?? null, $optionen);
        if ($pdo->getAttribute(PDO::ATTR_DRIVER_NAME) === 'sqlite') {
            $pdo->exec('PRAGMA busy_timeout = 5000');
            $pdo->exec('PRAGMA journal_mode = WAL');
            self::sqliteSchuetzen($konfig['dsn']);
        } else {
            $pdo->exec("SET NAMES utf8mb4");
        }
        return $pdo;
    }

    /** The SQLite file (and its WAL/SHM files, if present) may only be read by the web user: mode 0600. */
    private static function sqliteSchuetzen(string $dsn): void
    {
        $pfad = substr($dsn, strlen('sqlite:'));
        if ($pfad === '' || $pfad === ':memory:' || !str_starts_with($dsn, 'sqlite:')) {
            return;
        }
        foreach ([$pfad, $pfad . '-wal', $pfad . '-shm'] as $datei) {
            if (is_file($datei)) {
                @chmod($datei, 0600);
            }
        }
    }

    public static function installieren(PDO $pdo): void
    {
        $mysql = $pdo->getAttribute(PDO::ATTR_DRIVER_NAME) === 'mysql';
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
                ergebnis TEXT NULL,
                dateien_geloescht BIGINT NULL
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
        // a database made before F' has no column `bis_nr` in `vollstaende`
        if (!self::spalteDa($pdo, 'vollstaende', 'bis_nr')) {
            $pdo->exec('ALTER TABLE vollstaende ADD COLUMN bis_nr BIGINT NULL');
        }
        // orders carried out before this column are checked once more: whatever went already stays gone, and a
        // full state not older than the order stays (`Schwaerzungen::dateienLoeschen`)
        if (!self::spalteDa($pdo, 'schwaerzungen', 'dateien_geloescht')) {
            $pdo->exec('ALTER TABLE schwaerzungen ADD COLUMN dateien_geloescht BIGINT NULL');
        }
        foreach (['pakete', 'sperre', 'vorschlaege'] as $zaehler) {
            $st = $pdo->prepare('SELECT 1 FROM zaehler WHERE name = :n');
            $st->execute([':n' => $zaehler]);
            if ($st->fetchColumn() === false) {
                try {
                    $pdo->prepare('INSERT INTO zaehler (name, wert) VALUES (:n, 0)')->execute([':n' => $zaehler]);
                } catch (\PDOException $e) {
                    if (!self::istDoppelt($e)) {
                        throw $e;
                    }
                }
            }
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

    public static function istDoppelt(\PDOException $e): bool
    {
        return (string) $e->getCode() === '23000';
    }
}
