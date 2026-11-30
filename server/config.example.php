<?php

// Copy to `config.php` (same folder, OUTSIDE the document root) and fill in. `config.php` is never committed.
// No real values here.

return [
    // SQLite for development; on a PHP web space use MySQL, e.g. 'mysql:host=DBHOST;dbname=DBNAME;charset=utf8mb4'.
    'datenbank' => [
        'dsn' => 'sqlite:' . __DIR__ . '/storage/bv.sqlite',
        'benutzer' => null,
        'passwort' => null,
    ],

    // Documents, snapshots, schema marker. Must not be reachable over the web.
    'speicher_pfad' => __DIR__ . '/storage',

    // password_hash() of the set-up code (see bin/einrichtungscode.php). Only valid while no active
    // verwalter device exists. Empty = no set-up possible.
    'einrichtungscode_hash' => '',

    // Enforce read and write rights of users and the write lock on the server. false: every enrolled device may
    // read and write (rights then only apply in the app's interface). Set true once users exist (see README).
    'benutzerrechte' => false,

    // Optional global cap in bytes on stored documents plus full states. 0 = off. When a write would exceed it,
    // the server answers 413 'zu-gross'. Packages are not counted.
    'speicher_grenze_bytes' => 0,

    // Optional overrides of App::STANDARD_GRENZEN, e.g. 'anfragen_je_geraet_minute' => 600.
    'grenzen' => [],
];
