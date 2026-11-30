<?php

declare(strict_types=1);

namespace Buergerverein\Server;

use PDO;

/** Device list, invitations, block marks. Only public keys are stored. */
final class Geraete
{
    public function __construct(private PDO $pdo)
    {
    }

    /** @return array<string,mixed>|null */
    public function finden(string $id): ?array
    {
        $st = $this->pdo->prepare('SELECT * FROM geraete WHERE id = :id');
        $st->execute([':id' => $id]);
        $z = $st->fetch();
        return $z === false ? null : $z;
    }

    /** @return list<array<string,mixed>> */
    public function liste(): array
    {
        return $this->pdo->query(
            'SELECT id, bezeichnung, pruefcode, schluessel, verwalter, gesperrt, gesperrt_am, angemeldet, letzter_kontakt FROM geraete ORDER BY letzter_kontakt ASC, id ASC',
        )->fetchAll();
    }

    public function verwalterVorhanden(): bool
    {
        return $this->pdo->query('SELECT 1 FROM geraete WHERE verwalter = 1 AND gesperrt = 0 LIMIT 1')->fetchColumn() !== false;
    }

    /** Returns the one-time code (shown once; only its hash is stored). */
    public function einladungErstellen(int $jetzt, int $sekunden, bool $verwalter, ?string $vonGeraet): string
    {
        $code = bin2hex(random_bytes(16));
        $this->pdo->prepare(
            'INSERT INTO einladungen (code_hash, erstellt, gueltig_bis, verwalter, von_geraet) VALUES (:h, :e, :g, :v, :von)',
        )->execute([':h' => hash('sha256', $code), ':e' => $jetzt, ':g' => $jetzt + $sekunden, ':v' => $verwalter ? 1 : 0, ':von' => $vonGeraet]);
        return $code;
    }

    /** Uses the invitation (once, not expired) and registers the device, all or nothing. Returns whether it is a verwalter device. */
    public function anmelden(string $code, string $id, string $schluesselB64, string $pruefcode, string $bezeichnung, int $jetzt): bool
    {
        $this->pdo->beginTransaction();
        try {
            $st = $this->pdo->prepare(
                'UPDATE einladungen SET benutzt_am = :t, geraet = :g WHERE code_hash = :h AND benutzt_am IS NULL AND gueltig_bis >= :t2',
            );
            $st->execute([':t' => $jetzt, ':g' => $id, ':h' => hash('sha256', $code), ':t2' => $jetzt]);
            if ($st->rowCount() !== 1) {
                $this->pdo->rollBack();
                throw new HttpFehler(403, 'einladung-ungueltig');
            }
            $v = $this->pdo->prepare('SELECT verwalter, von_geraet FROM einladungen WHERE code_hash = :h');
            $v->execute([':h' => hash('sha256', $code)]);
            $einladung = $v->fetch();
            $verwalter = (int) $einladung['verwalter'] === 1;
            // SRV-9: an invitation made by a device that is blocked now is void
            if ($einladung['von_geraet'] !== null) {
                $von = $this->finden((string) $einladung['von_geraet']);
                if ($von === null || (int) $von['gesperrt'] === 1) {
                    $this->pdo->rollBack();
                    throw new HttpFehler(403, 'einladung-ungueltig');
                }
            }
            $this->pdo->prepare(
                'INSERT INTO geraete (id, schluessel, pruefcode, bezeichnung, verwalter, angemeldet, letzter_kontakt) VALUES (:id, :k, :p, :b, :v, :t, :t2)',
            )->execute([':id' => $id, ':k' => $schluesselB64, ':p' => $pruefcode, ':b' => $bezeichnung, ':v' => $verwalter ? 1 : 0, ':t' => $jetzt, ':t2' => $jetzt]);
            $this->pdo->commit();
            return $verwalter;
        } catch (\PDOException $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            if (Datenbank::istDoppelt($e)) {
                throw new HttpFehler(409, 'geraet-existiert');
            }
            throw $e;
        }
    }

    public function sperren(string $id, bool $sperren, int $jetzt): bool
    {
        $st = $this->pdo->prepare('UPDATE geraete SET gesperrt = :s, gesperrt_am = :t WHERE id = :id');
        $st->execute([':s' => $sperren ? 1 : 0, ':t' => $sperren ? $jetzt : null, ':id' => $id]);
        if ($sperren) {
            // SRV-9: the open invitations of a blocked device must not stay usable
            $this->pdo->prepare('DELETE FROM einladungen WHERE von_geraet = :id AND benutzt_am IS NULL')->execute([':id' => $id]);
        }
        return $this->finden($id) !== null;
    }

    /** Strictly increasing counter (replay protection) and contact time in one statement. */
    public function kontakt(string $id, int $zaehler, int $jetzt): bool
    {
        $st = $this->pdo->prepare('UPDATE geraete SET zaehler = :z, letzter_kontakt = :t WHERE id = :id AND zaehler < :z2');
        $st->execute([':z' => $zaehler, ':t' => $jetzt, ':id' => $id, ':z2' => $zaehler]);
        return $st->rowCount() === 1;
    }
}
