<?php

declare(strict_types=1);

namespace Buergerverein\Server;

use PDO;

/**
 * The one write lock of the whole app (F'): only its holder may append packets. Two kinds:
 * - online: the holder's browser sends contact signals; 5 minutes after the last one anyone else may take
 *   the lock. As long as nobody took it, the holder's next signal or write revives it.
 * - offline: for work without a connection; kept until it is given back or lifted by a user with write
 *   right. `bis` is the planned end (shown to the others).
 * The server's clock counts, never the device's. The kind of lock gives no right to read content: the
 * server only compares marks.
 */
final class Schreibsperre
{
    public function __construct(private PDO $pdo, private int $onlineSekunden = 300)
    {
    }

    /** The lock as it stands, expired online locks included (`frei` tells), or null for none. @return array<string,mixed>|null */
    public function zeile(): ?array
    {
        $z = $this->pdo->query('SELECT * FROM schreibsperre WHERE id = 1')->fetch();
        return $z === false ? null : $z;
    }

    /** Whether others may take it now. @param array<string,mixed>|null $z */
    public function frei(?array $z, int $jetzt): bool
    {
        return $z === null || ($z['art'] === 'online' && (int) $z['letzter_kontakt'] + $this->onlineSekunden < $jetzt);
    }

    /** @return array<string,mixed> what everybody may see of the lock */
    public function status(int $jetzt): array
    {
        $z = $this->zeile();
        if ($this->frei($z, $jetzt)) {
            return ['frei' => true];
        }
        return [
            'frei' => false,
            'art' => $z['art'],
            'benutzer' => $z['benutzer'],
            'seit' => (int) $z['seit'],
            'sekundenSeitKontakt' => max(0, $jetzt - (int) $z['letzter_kontakt']),
            'bis' => $z['bis'] === null ? null : (int) $z['bis'],
            'basisNr' => (int) $z['basis_nr'],
        ];
    }

    /**
     * Takes the lock. The device must be up to date (`stand` = the highest package number it holds):
     * nobody writes while it is held, so what it adds follows the head. The same user on the same
     * device may ask again (a reload) and gets a new mark.
     *
     * @return array{marke:string,epoche:int,art:string,basisNr:int,bis:?int}
     */
    public function anfordern(string $benutzer, string $geraet, string $art, ?int $bis, int $stand, int $kopf, int $jetzt): array
    {
        if ($art !== 'online' && $art !== 'offline') {
            throw new HttpFehler(400, 'ungueltige-anfrage');
        }
        if ($stand !== $kopf) {
            throw new HttpFehler(409, 'nicht-aktuell', []);
        }
        $this->pdo->beginTransaction();
        try {
            $this->pdo->prepare(
                "DELETE FROM schreibsperre WHERE id = 1 AND ((art = 'online' AND letzter_kontakt < :grenze) OR (benutzer = :b AND geraet = :g))",
            )->execute([':grenze' => $jetzt - $this->onlineSekunden, ':b' => $benutzer, ':g' => $geraet]);
            $marke = bin2hex(random_bytes(16));
            $this->pdo->exec("UPDATE zaehler SET wert = wert + 1 WHERE name = 'sperre'");
            $epoche = (int) $this->pdo->query("SELECT wert FROM zaehler WHERE name = 'sperre'")->fetchColumn();
            $this->pdo->prepare(
                'INSERT INTO schreibsperre (id, art, benutzer, geraet, marke, epoche, seit, letzter_kontakt, bis, basis_nr) VALUES (1, :a, :b, :g, :m, :e, :s, :k, :bis, :n)',
            )->execute([':a' => $art, ':b' => $benutzer, ':g' => $geraet, ':m' => $marke, ':e' => $epoche, ':s' => $jetzt, ':k' => $jetzt, ':bis' => $bis, ':n' => $kopf]);
            $this->pdo->commit();
        } catch (\PDOException $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            if (!Datenbank::istDoppelt($e)) {
                throw $e;
            }
            throw new HttpFehler(423, 'gesperrt-durch-anderen');
        }
        return ['marke' => $marke, 'epoche' => $epoche, 'art' => $art, 'basisNr' => $kopf, 'bis' => $bis];
    }

    /** A contact signal (also counts as a write). False when the mark is not the lock's any more (lost). */
    public function signal(string $marke, int $jetzt): bool
    {
        $st = $this->pdo->prepare('UPDATE schreibsperre SET letzter_kontakt = :t WHERE id = 1 AND marke = :m');
        $st->execute([':t' => $jetzt, ':m' => $marke]);
        return $st->rowCount() === 1;
    }

    /** The lock row when this mark is its mark and the user and device are the holder's, else null. @return array<string,mixed>|null */
    public function haelt(string $marke, string $benutzer, string $geraet): ?array
    {
        $z = $this->zeile();
        if ($z === null || !hash_equals((string) $z['marke'], $marke) || $z['benutzer'] !== $benutzer || $z['geraet'] !== $geraet) {
            return null;
        }
        return $z;
    }

    public function freigeben(string $marke): bool
    {
        $st = $this->pdo->prepare('DELETE FROM schreibsperre WHERE id = 1 AND marke = :m');
        $st->execute([':m' => $marke]);
        return $st->rowCount() === 1;
    }

    /**
     * Lifts the lock (someone else's, or the own one after a crash). Remembered, so the former holder can hand in
     * what he did as proposals. Returns the lifted lock or null when there is none.
     *
     * @return array<string,mixed>|null
     */
    public function aufheben(string $vonBenutzer, int $jetzt): ?array
    {
        $z = $this->zeile();
        if ($z === null) {
            return null;
        }
        $this->pdo->beginTransaction();
        try {
            $this->pdo->prepare(
                'INSERT INTO aufgehobene_sperren (marke, epoche, art, benutzer, geraet, basis_nr, aufgehoben, von_benutzer) VALUES (:m, :e, :a, :b, :g, :n, :t, :v)',
            )->execute([':m' => $z['marke'], ':e' => $z['epoche'], ':a' => $z['art'], ':b' => $z['benutzer'], ':g' => $z['geraet'], ':n' => $z['basis_nr'], ':t' => $jetzt, ':v' => $vonBenutzer]);
            $this->pdo->prepare('DELETE FROM schreibsperre WHERE id = 1 AND marke = :m')->execute([':m' => $z['marke']]);
            $this->pdo->commit();
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
        return $z;
    }

    /** A lifted lock by its mark. @return array<string,mixed>|null */
    public function aufgehobene(string $marke): ?array
    {
        $st = $this->pdo->prepare('SELECT * FROM aufgehobene_sperren WHERE marke = :m');
        $st->execute([':m' => $marke]);
        $z = $st->fetch();
        return $z === false ? null : $z;
    }
}
