<?php

declare(strict_types=1);

namespace Buergerverein\Server;

use PDO;

/** Fixed-window rate limit kept in the database (nothing in shared memory; works across PHP processes). */
final class Ratenbegrenzung
{
    public function __construct(private PDO $pdo, private \Closure $uhr)
    {
    }

    /** Counts one request; false = limit exceeded in this minute. */
    public function zaehlen(string $schluessel, int $limit): bool
    {
        $fenster = intdiv(($this->uhr)(), 60);
        $up = $this->pdo->prepare('UPDATE ratenbegrenzung SET anzahl = anzahl + 1 WHERE schluessel = :s AND fenster = :f');
        $up->execute([':s' => $schluessel, ':f' => $fenster]);
        if ($up->rowCount() === 0) {
            try {
                $this->pdo->prepare('INSERT INTO ratenbegrenzung (schluessel, fenster, anzahl) VALUES (:s, :f, 1)')
                    ->execute([':s' => $schluessel, ':f' => $fenster]);
                if (random_int(1, 50) === 1) {
                    $this->pdo->prepare('DELETE FROM ratenbegrenzung WHERE fenster < :f')->execute([':f' => $fenster - 60]);
                }
                return $limit >= 1;
            } catch (\PDOException $e) {
                if (!Datenbank::istDoppelt($e)) {
                    throw $e;
                }
                $up->execute([':s' => $schluessel, ':f' => $fenster]);
            }
        }
        $st = $this->pdo->prepare('SELECT anzahl FROM ratenbegrenzung WHERE schluessel = :s AND fenster = :f');
        $st->execute([':s' => $schluessel, ':f' => $fenster]);
        return (int) $st->fetchColumn() <= $limit;
    }

    /** Takes one count of the minute of `$zeit` back (an attempt that turned out fine). */
    public function zuruecknehmen(string $schluessel, int $zeit): void
    {
        $this->pdo->prepare('UPDATE ratenbegrenzung SET anzahl = anzahl - 1 WHERE schluessel = :s AND fenster = :f AND anzahl > 0')
            ->execute([':s' => $schluessel, ':f' => intdiv($zeit, 60)]);
    }
}
