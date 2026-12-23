<?php

declare(strict_types=1);

// Single entry point of the exchange server. Routes are taken from the path after /api.php or /api
// (see .htaccess). Everything else lives outside the document root.

require __DIR__ . '/../src/autoload.php';

use Buergerverein\Server\Anfrage;
use Buergerverein\Server\Antwort;
use Buergerverein\Server\App;
use Buergerverein\Server\Datenbank;

ini_set('display_errors', '0');

$senden = static function (Antwort $r, string $methode): void {
    $r->senden($methode === 'HEAD');
};

try {
    $datei = getenv('BV_KONFIG') ?: __DIR__ . '/../config.php';
    if (!is_file($datei)) {
        throw new RuntimeException('config missing');
    }
    /** @var array<string,mixed> $konfig */
    $konfig = require $datei;
    $speicher = (string) $konfig['speicher_pfad'];
    $pdo = Datenbank::verbinden($konfig['datenbank']);
    // bump the number when tables or columns are added: the (idempotent) installation runs once more
    $marke = $speicher . '/.schema-4';
    if (!is_file($marke)) {
        Datenbank::installieren($pdo);
        \Buergerverein\Server\Dateiablage::speicherSchuetzen($speicher);
        @file_put_contents($marke, '4');
    }
    $anfrage = Anfrage::ausGlobalen();
    $app = new App($pdo, $speicher, $konfig);
    $senden($app->verarbeiten($anfrage), $anfrage->methode);
} catch (Throwable $e) {
    error_log('bv-server: ' . get_class($e) . ': ' . $e->getMessage());
    $senden(Antwort::json(500, ['fehler' => 'intern'], ['Cache-Control' => 'no-store']), (string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'));
}
