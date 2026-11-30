<?php

declare(strict_types=1);

namespace Buergerverein\Server;

/** A refusal with a fixed, harmless code (never internals). */
final class HttpFehler extends \RuntimeException
{
    /** @param array<string,string> $kopf */
    public function __construct(
        public readonly int $status,
        public readonly string $kennung,
        public readonly array $kopf = [],
    ) {
        parent::__construct($kennung);
    }

    public static function gesperrt(): self
    {
        return new self(403, 'gesperrt');
    }
}
