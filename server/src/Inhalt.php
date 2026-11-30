<?php

declare(strict_types=1);

namespace Buergerverein\Server;

/** A request body read once with a hard limit; held in a temp stream (spills to disk), hashed while reading. */
final class Inhalt
{
    /** @param resource $strom */
    private function __construct(
        private $strom,
        public readonly int $groesse,
        public readonly string $sha256,
    ) {
    }

    /** @param resource $quelle */
    public static function lesen($quelle, int $limit): self
    {
        $strom = fopen('php://temp/maxmemory:2097152', 'w+b');
        if ($strom === false) {
            throw new \RuntimeException('temp stream');
        }
        $hash = hash_init('sha256');
        $summe = 0;
        while (!feof($quelle)) {
            $teil = fread($quelle, 65536);
            if ($teil === false) {
                break;
            }
            if ($teil === '') {
                continue;
            }
            $summe += strlen($teil);
            if ($summe > $limit) {
                fclose($strom);
                throw new HttpFehler(413, 'zu-gross');
            }
            hash_update($hash, $teil);
            fwrite($strom, $teil);
        }
        rewind($strom);
        return new self($strom, $summe, hash_final($hash));
    }

    public static function ausText(string $text): self
    {
        $q = fopen('php://temp', 'w+b');
        fwrite($q, $text);
        rewind($q);
        $i = self::lesen($q, PHP_INT_MAX);
        fclose($q);
        return $i;
    }

    public function text(): string
    {
        rewind($this->strom);
        $t = stream_get_contents($this->strom);
        return $t === false ? '' : $t;
    }

    /** Copy the bytes into a file (mode 0600). */
    public function inDatei(string $ziel): void
    {
        rewind($this->strom);
        $f = fopen($ziel, 'wb');
        if ($f === false) {
            throw new \RuntimeException('cannot write');
        }
        chmod($ziel, 0600);
        stream_copy_to_stream($this->strom, $f);
        fclose($f);
    }
}
