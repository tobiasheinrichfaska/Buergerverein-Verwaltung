<?php

declare(strict_types=1);

namespace Buergerverein\Server;

use PDO;

/**
 * What the holder of a lifted lock handed in (F'): sealed blocks the server cannot read, kept apart from the
 * packages until a user with write right has dealt with them. Idempotent by the SHA-256 of the block.
 */
final class Vorschlaege
{
    public function __construct(private PDO $pdo)
    {
    }

    /** @return array{nr:int,kennung:string,neu:bool} */
    public function ablegen(string $blockB64, int $groesse, string $kennung, string $benutzer, string $geraet, int $epoche, int $basis, string $signatur, int $jetzt): array
    {
        $st = $this->pdo->prepare('SELECT nr FROM vorschlaege WHERE kennung = :k');
        $st->execute([':k' => $kennung]);
        $da = $st->fetchColumn();
        if ($da !== false) {
            return ['nr' => (int) $da, 'kennung' => $kennung, 'neu' => false];
        }
        $this->pdo->beginTransaction();
        try {
            $this->pdo->exec("UPDATE zaehler SET wert = wert + 1 WHERE name = 'vorschlaege'");
            $nr = (int) $this->pdo->query("SELECT wert FROM zaehler WHERE name = 'vorschlaege'")->fetchColumn();
            $this->pdo->prepare(
                'INSERT INTO vorschlaege (nr, kennung, benutzer, geraet, epoche, basis_nr, block, signatur, groesse, angelegt) VALUES (:nr, :k, :b, :g, :e, :bn, :bl, :s, :gr, :t)',
            )->execute([':nr' => $nr, ':k' => $kennung, ':b' => $benutzer, ':g' => $geraet, ':e' => $epoche, ':bn' => $basis, ':bl' => $blockB64, ':s' => $signatur, ':gr' => $groesse, ':t' => $jetzt]);
            $this->pdo->commit();
            return ['nr' => $nr, 'kennung' => $kennung, 'neu' => true];
        } catch (\PDOException $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            if (Datenbank::istDoppelt($e)) {
                return $this->ablegen($blockB64, $groesse, $kennung, $benutzer, $geraet, $epoche, $basis, $signatur, $jetzt);
            }
            throw $e;
        }
    }

    /** @return list<array<string,mixed>> */
    public function seit(int $seit, int $limit): array
    {
        $st = $this->pdo->prepare('SELECT nr, kennung, benutzer, geraet, epoche, basis_nr, block, signatur, angelegt FROM vorschlaege WHERE nr > :s ORDER BY nr ASC LIMIT :l');
        $st->bindValue(':s', $seit, PDO::PARAM_INT);
        $st->bindValue(':l', $limit, PDO::PARAM_INT);
        $st->execute();
        $liste = [];
        foreach ($st->fetchAll() as $z) {
            $liste[] = [
                'nr' => (int) $z['nr'],
                'kennung' => $z['kennung'],
                'benutzer' => $z['benutzer'],
                'geraet' => $z['geraet'],
                'epoche' => (int) $z['epoche'],
                'basisNr' => (int) $z['basis_nr'],
                'block' => $z['block'],
                'signatur' => $z['signatur'],
                'zeit' => (int) $z['angelegt'],
            ];
        }
        return $liste;
    }

    public function loeschen(int $nr): bool
    {
        $st = $this->pdo->prepare('DELETE FROM vorschlaege WHERE nr = :n');
        $st->execute([':n' => $nr]);
        return $st->rowCount() === 1;
    }
}
