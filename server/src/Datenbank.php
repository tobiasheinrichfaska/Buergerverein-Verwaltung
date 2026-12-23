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

    /** Brings the schema to the current version (see Migrationen); idempotent, safe on installations that predate it. */
    public static function installieren(PDO $pdo): void
    {
        Migrationen::migrieren($pdo);
    }

    public static function istDoppelt(\PDOException $e): bool
    {
        return (string) $e->getCode() === '23000';
    }
}
