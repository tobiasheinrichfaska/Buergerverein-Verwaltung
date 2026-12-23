<?php

declare(strict_types=1);

namespace Buergerverein\Server;

use PDO;

/**
 * Users with a read and a write right (writing includes reading), their login and their sessions.
 * The device derives a login secret from the passphrase (apart from the key that wraps the data key);
 * the server keeps only a hash of that secret and hands out the user's wrapped data key (`bund`) to a
 * correct login. It never sees the passphrase or the data key.
 */
final class Benutzer
{
    public function __construct(private PDO $pdo, private int $bcryptKosten = 10)
    {
    }

    public static function namePruefen(mixed $n): bool
    {
        return is_string($n) && $n !== '' && mb_strlen($n) <= 64 && preg_match('/[\x00-\x1f\x7f]/', $n) !== 1 && trim($n) === $n;
    }

    public static function geheimnisPruefen(mixed $g): bool
    {
        return is_string($g) && preg_match('/^[A-Za-z0-9_-]{32,64}$/', $g) === 1;
    }

    /** @return array<string,mixed>|null */
    public function finden(string $name): ?array
    {
        $st = $this->pdo->prepare('SELECT * FROM benutzer WHERE name = :n');
        $st->execute([':n' => $name]);
        $z = $st->fetch();
        // MariaDB compares names without case and accents; a variant would get its own login limit
        return $z === false || $z['name'] !== $name ? null : $z;
    }

    public function anlegen(string $name, string $geheimnis, bool $lesen, bool $schreiben, string $bund, int $jetzt): void
    {
        try {
            $this->pdo->prepare(
                'INSERT INTO benutzer (name, auth_hash, lesen, schreiben, bund, angelegt) VALUES (:n, :h, :l, :s, :b, :t)',
            )->execute([
                ':n' => $name,
                ':h' => password_hash($geheimnis, PASSWORD_BCRYPT, ['cost' => $this->bcryptKosten]),
                ':l' => ($lesen || $schreiben) ? 1 : 0,
                ':s' => $schreiben ? 1 : 0,
                ':b' => $bund,
                ':t' => $jetzt,
            ]);
        } catch (\PDOException $e) {
            if (Datenbank::istDoppelt($e)) {
                throw new HttpFehler(409, 'benutzer-existiert');
            }
            throw $e;
        }
    }

    public function rechteSetzen(string $name, bool $lesen, bool $schreiben): bool
    {
        if ($this->finden($name) === null) {
            return false;
        }
        $st = $this->pdo->prepare('UPDATE benutzer SET lesen = :l, schreiben = :s WHERE name = :n');
        $st->execute([':l' => ($lesen || $schreiben) ? 1 : 0, ':s' => $schreiben ? 1 : 0, ':n' => $name]);
        return true;
    }

    public function entfernen(string $name): bool
    {
        if ($this->finden($name) === null) {
            return false;
        }
        $this->pdo->prepare('DELETE FROM sitzungen WHERE benutzer = :n')->execute([':n' => $name]);
        $st = $this->pdo->prepare('DELETE FROM benutzer WHERE name = :n');
        $st->execute([':n' => $name]);
        return $st->rowCount() === 1;
    }

    /** @return list<array<string,mixed>> */
    public function liste(): array
    {
        return $this->pdo->query('SELECT name, lesen, schreiben, angelegt, letzte_anmeldung FROM benutzer ORDER BY name')->fetchAll();
    }

    /** Checks the secret (also for an unknown name, so the time says nothing). @return array<string,mixed>|null */
    public function pruefen(string $name, string $geheimnis): ?array
    {
        $z = $this->finden($name);
        // a fixed stand-in of the same cost: making one here would double the time of an unknown name
        $hash = $z === null ? sprintf('$2y$%02d$%s', $this->bcryptKosten, str_repeat('.', 53)) : (string) $z['auth_hash'];
        $ok = password_verify($geheimnis, $hash);
        return $ok && $z !== null ? $z : null;
    }

    /** Sets a new login secret and ends the user's sessions, except the one with the token `$behalten`. */
    public function geheimnisSetzen(string $name, string $geheimnis, string $bund, ?string $behalten = null): void
    {
        $sql = 'DELETE FROM sitzungen WHERE benutzer = :n';
        $par = [':n' => $name];
        if ($behalten !== null) {
            $sql .= ' AND token_hash <> :h';
            $par[':h'] = hash('sha256', $behalten);
        }
        $this->pdo->prepare($sql)->execute($par);
        $this->pdo->prepare('UPDATE benutzer SET auth_hash = :h, bund = :b WHERE name = :n')->execute([
            ':h' => password_hash($geheimnis, PASSWORD_BCRYPT, ['cost' => $this->bcryptKosten]),
            ':b' => $bund,
            ':n' => $name,
        ]);
    }

    /** A new session; returns the token (shown once, only its hash is stored). */
    public function sitzungErstellen(string $name, string $geraet, int $jetzt, int $sekunden): string
    {
        $token = bin2hex(random_bytes(24));
        $this->pdo->prepare('DELETE FROM sitzungen WHERE gueltig_bis < :t')->execute([':t' => $jetzt]);
        $this->pdo->prepare(
            'INSERT INTO sitzungen (token_hash, benutzer, geraet, erstellt, gueltig_bis) VALUES (:h, :b, :g, :e, :v)',
        )->execute([':h' => hash('sha256', $token), ':b' => $name, ':g' => $geraet, ':e' => $jetzt, ':v' => $jetzt + $sekunden]);
        $this->pdo->prepare('UPDATE benutzer SET letzte_anmeldung = :t WHERE name = :n')->execute([':t' => $jetzt, ':n' => $name]);
        return $token;
    }

    /** The user row of a valid session of this device, with the current rights; else null. @return array<string,mixed>|null */
    public function sitzung(string $token, string $geraet, int $jetzt): ?array
    {
        if (preg_match('/^[0-9a-f]{48}$/', $token) !== 1) {
            return null;
        }
        $st = $this->pdo->prepare(
            'SELECT b.* FROM sitzungen s JOIN benutzer b ON b.name = s.benutzer WHERE s.token_hash = :h AND s.geraet = :g AND s.gueltig_bis >= :t',
        );
        $st->execute([':h' => hash('sha256', $token), ':g' => $geraet, ':t' => $jetzt]);
        $z = $st->fetch();
        return $z === false ? null : $z;
    }

    public function sitzungBeenden(string $token): void
    {
        $this->pdo->prepare('DELETE FROM sitzungen WHERE token_hash = :h')->execute([':h' => hash('sha256', $token)]);
    }
}
