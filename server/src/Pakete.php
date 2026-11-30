<?php

declare(strict_types=1);

namespace Buergerverein\Server;

use PDO;

/** Opaque encrypted blocks with a global, gapless running number. The server reads no content. */
final class Pakete
{
    public function __construct(private PDO $pdo)
    {
    }

    /**
     * Idempotent by SHA-256 of the block bytes. The number comes from a counter row updated in the same
     * transaction as the insert: a rolled-back insert leaves no gap, and the row lock makes commits
     * (and so visibility) happen in number order, also on MySQL.
     *
     * @return array{nr:int,kennung:string,neu:bool}
     */
    public function ablegen(string $blockB64, int $groesse, string $kennung, string $signatur, string $geraet, int $jetzt): array
    {
        for ($versuch = 0; $versuch < 3; $versuch++) {
            $vorhanden = $this->nummer($kennung);
            if ($vorhanden !== null) {
                return ['nr' => $vorhanden, 'kennung' => $kennung, 'neu' => false];
            }
            $this->pdo->beginTransaction();
            try {
                $this->pdo->exec("UPDATE zaehler SET wert = wert + 1 WHERE name = 'pakete'");
                $nr = (int) $this->pdo->query("SELECT wert FROM zaehler WHERE name = 'pakete'")->fetchColumn();
                $this->pdo->prepare(
                    'INSERT INTO pakete (nr, kennung, geraet, block, signatur, groesse, angelegt) VALUES (:nr, :k, :g, :b, :s, :gr, :t)',
                )->execute([':nr' => $nr, ':k' => $kennung, ':g' => $geraet, ':b' => $blockB64, ':s' => $signatur, ':gr' => $groesse, ':t' => $jetzt]);
                $this->pdo->commit();
                return ['nr' => $nr, 'kennung' => $kennung, 'neu' => true];
            } catch (\PDOException $e) {
                if ($this->pdo->inTransaction()) {
                    $this->pdo->rollBack();
                }
                if (!Datenbank::istDoppelt($e)) {
                    throw $e;
                }
                // a parallel request stored the same block first: look it up again
            }
        }
        throw new \RuntimeException('could not store package');
    }

    private function nummer(string $kennung): ?int
    {
        $st = $this->pdo->prepare('SELECT nr FROM pakete WHERE kennung = :k');
        $st->execute([':k' => $kennung]);
        $n = $st->fetchColumn();
        return $n === false ? null : (int) $n;
    }

    /** @return array{pakete:list<array<string,mixed>>,letzte:int,mehr:bool,hoechste:int} */
    public function seit(int $seit, int $limit, int $maxBytes): array
    {
        $st = $this->pdo->prepare('SELECT nr, kennung, geraet, block, signatur, groesse, angelegt FROM pakete WHERE nr > :s ORDER BY nr ASC LIMIT :l');
        $st->bindValue(':s', $seit, PDO::PARAM_INT);
        $st->bindValue(':l', $limit, PDO::PARAM_INT);
        $st->execute();
        $liste = [];
        $summe = 0;
        $letzte = $seit;
        while (($z = $st->fetch()) !== false) {
            $summe += strlen((string) $z['block']);
            if ($liste !== [] && $summe > $maxBytes) {
                break;
            }
            $liste[] = [
                'nr' => (int) $z['nr'],
                'kennung' => $z['kennung'],
                'geraet' => $z['geraet'],
                'block' => $z['block'],
                'signatur' => $z['signatur'],
                'zeit' => (int) $z['angelegt'],
            ];
            $letzte = (int) $z['nr'];
        }
        $hoechste = $this->kopf();
        $aelteste = (int) $this->pdo->query('SELECT MIN(nr) FROM pakete')->fetchColumn();
        // `aelteste`: the retention deletes no package (SRV-1), but a restored or older server may lack the first
        // ones: a device whose stand lies before it needs a full state
        return ['pakete' => $liste, 'letzte' => $letzte, 'mehr' => $letzte < $hoechste, 'hoechste' => $hoechste, 'aelteste' => $aelteste];
    }

    /** The highest number given so far (the head); 0 for none. */
    public function kopf(): int
    {
        return (int) $this->pdo->query("SELECT wert FROM zaehler WHERE name = 'pakete'")->fetchColumn();
    }
}
