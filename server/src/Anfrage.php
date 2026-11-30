<?php

declare(strict_types=1);

namespace Buergerverein\Server;

/** The parts of an HTTP request the server needs. Header names are stored in lower case. */
final class Anfrage
{
    /** @var callable():resource */
    private $quelle;
    private ?Inhalt $inhalt = null;

    /**
     * @param array<string,string> $kopfzeilen lower-case names
     * @param callable():resource $quelle opens the body stream
     */
    public function __construct(
        public readonly string $methode,
        public readonly string $pfad,
        public readonly string $rohAbfrage,
        public readonly array $kopfzeilen,
        public readonly string $adresse,
        callable $quelle,
    ) {
        $this->quelle = $quelle;
    }

    /** @param array<string,string> $kopf */
    public static function ausText(string $methode, string $pfadMitAbfrage, array $kopf = [], string $koerper = '', string $adresse = '203.0.113.7'): self
    {
        $teile = explode('?', $pfadMitAbfrage, 2);
        $k = [];
        foreach ($kopf as $n => $w) {
            $k[strtolower($n)] = $w;
        }
        if (!isset($k['content-length'])) {
            $k['content-length'] = (string) strlen($koerper);
        }
        return new self(strtoupper($methode), $teile[0], $teile[1] ?? '', $k, $adresse, static function () use ($koerper) {
            $q = fopen('php://temp', 'w+b');
            fwrite($q, $koerper);
            rewind($q);
            return $q;
        });
    }

    /** From the PHP request. The route path is what follows `/api.php` or `/api` (so URL rewriting does not matter). */
    public static function ausGlobalen(): self
    {
        $uri = (string) ($_SERVER['REQUEST_URI'] ?? '/');
        $teile = explode('?', $uri, 2);
        $pfad = rawurldecode($teile[0]);
        foreach (['/api.php', '/api'] as $basis) {
            if ($pfad === $basis || strncmp($pfad, $basis . '/', strlen($basis) + 1) === 0) {
                $pfad = substr($pfad, strlen($basis));
                break;
            }
        }
        $kopf = [];
        foreach ($_SERVER as $n => $w) {
            if (!is_string($w)) {
                continue;
            }
            if (strncmp($n, 'HTTP_', 5) === 0) {
                $kopf[strtolower(str_replace('_', '-', substr($n, 5)))] = $w;
            } elseif ($n === 'CONTENT_TYPE' || $n === 'CONTENT_LENGTH') {
                $kopf[strtolower(str_replace('_', '-', $n))] = $w;
            }
        }
        return new self(
            strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET')),
            $pfad === '' ? '/' : $pfad,
            $teile[1] ?? '',
            $kopf,
            (string) ($_SERVER['REMOTE_ADDR'] ?? ''),
            static fn () => fopen('php://input', 'rb'),
        );
    }

    public function kopf(string $name): ?string
    {
        return $this->kopfzeilen[strtolower($name)] ?? null;
    }

    /** What the signature covers as "path": route path plus raw query string. */
    public function pfadMitAbfrage(): string
    {
        return $this->rohAbfrage === '' ? $this->pfad : $this->pfad . '?' . $this->rohAbfrage;
    }

    /** @return array<string,string> */
    public function abfrage(): array
    {
        parse_str($this->rohAbfrage, $a);
        $r = [];
        foreach ($a as $k => $w) {
            if (is_string($w)) {
                $r[(string) $k] = $w;
            }
        }
        return $r;
    }

    public function inhalt(int $limit): Inhalt
    {
        if ($this->inhalt === null) {
            $laenge = $this->kopf('content-length');
            if ($laenge !== null && ctype_digit($laenge) && strlen($laenge) < 16 && (int) $laenge > $limit) {
                throw new HttpFehler(413, 'zu-gross');
            }
            $q = ($this->quelle)();
            try {
                $this->inhalt = Inhalt::lesen($q, $limit);
            } finally {
                fclose($q);
            }
        }
        return $this->inhalt;
    }
}
