<?php

declare(strict_types=1);

// Minimal PSR-4 style loader (no Composer at runtime).
spl_autoload_register(static function (string $klasse): void {
    $praefix = 'Buergerverein\\Server\\';
    if (strncmp($klasse, $praefix, strlen($praefix)) !== 0) {
        return;
    }
    $datei = __DIR__ . '/' . str_replace('\\', '/', substr($klasse, strlen($praefix))) . '.php';
    if (is_file($datei)) {
        require $datei;
    }
});
