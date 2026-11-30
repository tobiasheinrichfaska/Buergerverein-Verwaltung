<?php

declare(strict_types=1);

namespace Buergerverein\Server;

final class Antwort
{
    /** @param array<string,string> $kopf */
    public function __construct(
        public int $status,
        public array $kopf = [],
        public ?string $text = null,
        public ?string $datei = null,
        public ?int $laenge = null,
    ) {
    }

    /** @param array<mixed> $daten @param array<string,string> $kopf */
    public static function json(int $status, array $daten, array $kopf = []): self
    {
        $t = json_encode($daten === [] ? new \stdClass() : $daten, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        return new self($status, ['Content-Type' => 'application/json; charset=utf-8'] + $kopf, $t, null, strlen($t));
    }

    public static function datei(string $pfad, int $laenge): self
    {
        return new self(200, ['Content-Type' => 'application/octet-stream'], null, $pfad, $laenge);
    }

    /** @return array<mixed> */
    public function dekodiert(): array
    {
        $d = json_decode($this->text ?? '', true);
        return is_array($d) ? $d : [];
    }

    public function senden(bool $nurKopf): void
    {
        http_response_code($this->status);
        foreach ($this->kopf as $n => $w) {
            header($n . ': ' . $w);
        }
        if ($this->laenge !== null) {
            header('Content-Length: ' . $this->laenge);
        }
        if ($nurKopf) {
            return;
        }
        if ($this->datei !== null) {
            readfile($this->datei);
        } elseif ($this->text !== null) {
            echo $this->text;
        }
    }
}
