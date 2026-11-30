<?php

declare(strict_types=1);

// CLI: creates the tables (the API also does it once on its first request).

if (PHP_SAPI !== 'cli') {
    exit(1);
}
require __DIR__ . '/../src/autoload.php';

use Buergerverein\Server\Datenbank;

$konfig = require getenv('BV_KONFIG') ?: __DIR__ . '/../config.php';
Datenbank::installieren(Datenbank::verbinden($konfig['datenbank']));
fwrite(STDOUT, "Tabellen angelegt.\n");
