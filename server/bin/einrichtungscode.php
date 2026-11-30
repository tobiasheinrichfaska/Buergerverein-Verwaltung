<?php

declare(strict_types=1);

// CLI: makes a random set-up code and its hash for config.php. Show the code only to the person
// setting up; put only the hash into config.php.

if (PHP_SAPI !== 'cli') {
    exit(1);
}
$code = bin2hex(random_bytes(12));
fwrite(STDOUT, "Einrichtungscode (einmal notieren, nicht speichern): $code\n");
fwrite(STDOUT, "einrichtungscode_hash => '" . password_hash($code, PASSWORD_DEFAULT) . "'\n");
