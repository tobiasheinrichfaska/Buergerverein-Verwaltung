<?php

declare(strict_types=1);

// Stand-alone probe of the hosting environment (one file, no database, no config, no other server code).
// Upload, change the access code below, open it in the browser (or run it on the command line), then DELETE it.
// It writes nothing except one short temporary file in the system temp folder, which it removes again.

// Change this value before use. As long as it is unchanged the script refuses to run.
const ZUGANGSCODE = 'HIER-AENDERN';

const PLATZHALTER = 'HIER-AENDERN';
const COOKIE_NAME = '__Host-bvpruefung';

$cli = PHP_SAPI === 'cli';

/** @var list<array{string,string,string}> $zeilen name, status (OK|WARNUNG|FEHLER|INFO), value */
$zeilen = [];
/** @var list<string> $werte */
$werte = [];

function punkt(string $name, string $status, string $wert): void
{
    global $zeilen, $werte;
    $zeilen[] = [$name, $status, $wert];
    $werte[] = $name . ': ' . $wert . ' [' . $status . ']';
}

function abschnitt(string $titel): void
{
    global $zeilen;
    $zeilen[] = ['', 'TITEL', $titel];
}

function ausgeben(bool $cli, array $zeilen, array $werte, string $kopf): void
{
    if ($cli) {
        echo $kopf . "\n";
        foreach ($zeilen as [$n, $s, $w]) {
            echo $s === 'TITEL' ? "\n== $w ==\n" : sprintf("%-9s %-34s %s\n", $s, $n, $w);
        }
        echo "\n== Ergebnis für die Planung ==\n" . implode("\n", $werte) . "\n";
        return;
    }
    $h = static fn (string $t): string => htmlspecialchars($t, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    echo '<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="robots" content="noindex">'
        . '<title>Umgebung prüfen</title></head><body><h1>Umgebung prüfen</h1><pre>';
    echo $h($kopf) . "\n";
    foreach ($zeilen as [$n, $s, $w]) {
        echo $s === 'TITEL' ? "\n== " . $h($w) . " ==\n" : $h(sprintf("%-9s %-34s %s", $s, $n, $w)) . "\n";
    }
    echo "\n== Ergebnis für die Planung ==\n" . $h(implode("\n", $werte)) . "\n</pre></body></html>";
}

/** Bytes from a php.ini size like 128M; -1 means unlimited. */
function groesse(string $roh): int
{
    $roh = trim($roh);
    if ($roh === '' || $roh === '-1') {
        return -1;
    }
    $zahl = (int) $roh;
    return match (strtolower(substr($roh, -1))) {
        'g' => $zahl * 1024 ** 3,
        'm' => $zahl * 1024 ** 2,
        'k' => $zahl * 1024,
        default => $zahl,
    };
}

function mib(int $bytes): string
{
    return number_format($bytes / 1048576, 1, ',', '') . ' MiB';
}

function ms(float $sekunden): string
{
    return number_format($sekunden * 1000, 0, ',', '') . ' ms';
}

/** Only base names of paths leave the script. */
function nurNamen(string $liste): string
{
    if ($liste === '') {
        return '(leer)';
    }
    $teile = array_map(static fn (string $p): string => basename(rtrim($p, '/\\')) ?: '/', explode(PATH_SEPARATOR, $liste));
    return implode(' ', $teile);
}

// --- access protection -------------------------------------------------------------------------------------------

if (!$cli) {
    header('Content-Type: text/html; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Robots-Tag: noindex');
    header('X-Content-Type-Options: nosniff');
}

$code = '';
$schritt = 1;
if ($cli) {
    foreach (array_slice($_SERVER['argv'] ?? [], 1) as $arg) {
        if (str_starts_with($arg, '--code=')) {
            $code = substr($arg, 7);
        }
    }
} else {
    $code = is_string($_GET['code'] ?? null) ? $_GET['code'] : '';
    $schritt = ($_GET['schritt'] ?? '1') === '2' ? 2 : 1;
}

if (ZUGANGSCODE === PLATZHALTER || strlen(ZUGANGSCODE) < 12) {
    http_response_code(403);
    echo "Gesperrt: Der Zugangscode oben in der Datei ist noch der Platzhalter (oder kürzer als 12 Zeichen).\n"
        . "Ändern Sie ZUGANGSCODE in der Datei, laden Sie sie neu hoch und rufen Sie sie mit ?code=… auf.\n";
    exit;
}
if ($code === '' || !hash_equals(ZUGANGSCODE, $code)) {
    http_response_code(403);
    echo "Gesperrt: Der Zugangscode fehlt oder stimmt nicht (Aufruf mit ?code=…, auf der Kommandozeile --code=…).\n";
    exit;
}

// --- step 2: did the cookie come back? ---------------------------------------------------------------------------

if ($schritt === 2) {
    abschnitt('Cookie-Selbsttest (Zweitaufruf)');
    $zurueck = ($_COOKIE[COOKIE_NAME] ?? null) === 'ok';
    punkt(
        'Cookie __Host- zurückgesendet',
        $zurueck ? 'OK' : 'FEHLER',
        $zurueck ? 'ja' : 'nein (HTTPS fehlt, Proxy verändert Cookies oder der Browser lehnt es ab)'
    );
    ausgeben(false, $zeilen, $werte, 'Zweitaufruf für den Cookie-Test. Ergebnis von Schritt 1 bitte zusätzlich kopieren.');
    exit;
}

// --- PHP and extensions ------------------------------------------------------------------------------------------

abschnitt('PHP');
punkt('PHP-Version', version_compare(PHP_VERSION, '8.2.0', '>=') ? 'OK' : 'FEHLER', PHP_VERSION . ' (Soll ≥ 8.2)');
punkt('SAPI', 'INFO', PHP_SAPI);
foreach (['pdo_mysql', 'pdo_sqlite', 'openssl', 'intl', 'sodium', 'mbstring', 'zlib', 'json', 'ctype', 'hash'] as $erw) {
    $da = extension_loaded($erw);
    $kritisch = in_array($erw, ['openssl', 'json', 'hash', 'ctype'], true);
    punkt('Erweiterung ' . $erw, $da ? 'OK' : ($kritisch || $erw === 'pdo_mysql' ? 'FEHLER' : 'WARNUNG'), $da ? 'vorhanden' : 'fehlt');
}
punkt('random_bytes', function_exists('random_bytes') ? 'OK' : 'FEHLER', function_exists('random_bytes') ? 'vorhanden' : 'fehlt');

// --- password hashing --------------------------------------------------------------------------------------------

abschnitt('Passwort-Hashing');
$algos = function_exists('password_algos') ? password_algos() : [];
$hatArgon = in_array('argon2id', $algos, true) && defined('PASSWORD_ARGON2ID');
punkt('password_algos()', 'INFO', $algos ? implode(', ', $algos) : '(nicht verfügbar)');
punkt('Argon2id', $hatArgon ? 'OK' : 'WARNUNG', $hatArgon ? 'vorhanden' : 'fehlt (bcrypt als Ausweichlösung)');

foreach ([10, 12] as $kosten) {
    $t = hrtime(true);
    $h = password_hash('pruefung', PASSWORD_BCRYPT, ['cost' => $kosten]);
    $dauer = (hrtime(true) - $t) / 1e9;
    punkt('bcrypt cost ' . $kosten . ' (hash)', $dauer > 1.0 ? 'WARNUNG' : 'OK', ms($dauer));
    if ($kosten === 12) {
        $t = hrtime(true);
        password_verify('pruefung', $h);
        punkt('bcrypt cost 12 (1 Verify)', 'INFO', ms((hrtime(true) - $t) / 1e9));
    }
}
if ($hatArgon) {
    $t = hrtime(true);
    $h = password_hash('pruefung', PASSWORD_ARGON2ID, ['memory_cost' => 19456, 'time_cost' => 2, 'threads' => 1]);
    $dauer = (hrtime(true) - $t) / 1e9;
    punkt('Argon2id 19 MiB, t=2 (hash)', $dauer > 1.0 ? 'WARNUNG' : 'OK', ms($dauer));
    $t = hrtime(true);
    password_verify('pruefung', $h);
    punkt('Argon2id (1 Verify)', 'INFO', ms((hrtime(true) - $t) / 1e9));
}

// --- ini limits --------------------------------------------------------------------------------------------------

abschnitt('Grenzen und Einstellungen');
$met = (int) ini_get('max_execution_time');
punkt('max_execution_time', $met === 0 || $met >= 30 ? 'OK' : 'WARNUNG', $met === 0 ? 'unbegrenzt (0)' : $met . ' s');
$ml = groesse((string) ini_get('memory_limit'));
punkt('memory_limit', $ml === -1 || $ml >= 128 * 1048576 ? 'OK' : 'WARNUNG', $ml === -1 ? 'unbegrenzt' : mib($ml));
foreach (['post_max_size', 'upload_max_filesize'] as $ini) {
    $g = groesse((string) ini_get($ini));
    punkt($ini, $g === -1 || $g >= 8 * 1048576 ? 'OK' : 'WARNUNG', $g === -1 ? 'unbegrenzt' : mib($g));
}
$mv = (int) ini_get('max_input_vars');
punkt('max_input_vars', 'INFO', (string) $mv);
punkt('open_basedir', 'INFO', nurNamen((string) ini_get('open_basedir')));
$df = trim((string) ini_get('disable_functions'));
punkt('disable_functions', 'INFO', $df === '' ? '(leer)' : $df);
foreach (['session.save_handler', 'session.cookie_secure', 'session.cookie_httponly', 'session.cookie_samesite', 'session.use_strict_mode', 'session.gc_maxlifetime'] as $ini) {
    $v = ini_get($ini);
    punkt($ini, 'INFO', $v === false || $v === '' ? '(leer)' : (string) $v);
}
$tz = (string) ini_get('date.timezone');
punkt('date.timezone', $tz === '' ? 'WARNUNG' : 'OK', $tz === '' ? 'nicht gesetzt (Standard: ' . date_default_timezone_get() . ')' : $tz);

$stlOk = false;
if (function_exists('set_time_limit')) {
    $vorher = (int) ini_get('max_execution_time');
    @set_time_limit(37);
    $stlOk = (int) ini_get('max_execution_time') === 37;
    @set_time_limit($vorher);
}
punkt('set_time_limit wirkt', $stlOk ? 'OK' : 'WARNUNG', $stlOk ? 'ja' : 'nein (gesperrt oder wirkungslos)');

// --- request, HTTPS, cookies -------------------------------------------------------------------------------------

abschnitt('Anfrage und Cookies');
if ($cli) {
    punkt('HTTPS, Host, Adresse, Cookie', 'INFO', 'nur im Browser prüfbar (Kommandozeile)');
} else {
    $https = (!empty($_SERVER['HTTPS']) && strtolower((string) $_SERVER['HTTPS']) !== 'off')
        || ($_SERVER['SERVER_PORT'] ?? '') === '443';
    $proxy = strtolower((string) ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? ''));
    punkt('HTTPS direkt erkannt', $https ? 'OK' : ($proxy === 'https' ? 'WARNUNG' : 'FEHLER'), $https ? 'ja' : 'nein');
    punkt('X-Forwarded-Proto', 'INFO', $proxy === '' ? 'nicht gesendet' : 'gesendet (https: ' . ($proxy === 'https' ? 'ja' : 'nein') . ')');
    $host = (string) ($_SERVER['HTTP_HOST'] ?? '');
    punkt('Host-Kopf plausibel', preg_match('/^[a-z0-9.-]+(:\d+)?$/i', $host) === 1 ? 'OK' : 'WARNUNG', $host === '' ? 'fehlt' : 'vorhanden');
    $ip = (string) ($_SERVER['REMOTE_ADDR'] ?? '');
    $gueltig = filter_var($ip, FILTER_VALIDATE_IP) !== false;
    $oeffentlich = $gueltig && filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) !== false;
    punkt(
        'REMOTE_ADDR plausibel',
        $oeffentlich ? 'OK' : 'WARNUNG',
        !$gueltig ? 'keine gültige Adresse' : ($oeffentlich ? 'öffentliche Adresse (kein Proxy davor, wahrscheinlich)' : 'private/reservierte Adresse (Proxy davor?)')
    );
    $gesetzt = setcookie(COOKIE_NAME, 'ok', [
        'expires' => time() + 600,
        'path' => '/',
        'secure' => true,
        'httponly' => true,
        'samesite' => 'Strict',
    ]);
    punkt('Cookie __Host- gesetzt', $gesetzt ? 'OK' : 'FEHLER', $gesetzt ? 'Kopfzeile gesendet (Secure, Path=/, ohne Domain, HttpOnly, SameSite=Strict)' : 'nicht möglich');
    $selbst = ($_COOKIE[COOKIE_NAME] ?? null) === 'ok';
    punkt('Cookie bei diesem Aufruf schon da', 'INFO', $selbst ? 'ja (alter Cookie)' : 'nein (normal beim ersten Aufruf)');
    $weiter = '?code=' . rawurlencode($code) . '&schritt=2';
    $zeilen[] = ['', 'TITEL', 'Cookie-Test: zweiter Aufruf nötig'];
    $zeilen[] = ['Zweiter Aufruf', 'INFO', 'Unten den Link „zweiter Aufruf“ öffnen (dieselbe Adresse mit &schritt=2); er zeigt, ob der Cookie zurückkam'];
    $folgeAdresse = $weiter;
}

// --- directories -------------------------------------------------------------------------------------------------

abschnitt('Verzeichnisse und Temp');
$ablage = __DIR__ . '/../storage';
if (is_dir($ablage)) {
    punkt('../storage vorhanden', 'OK', 'ja');
    punkt('../storage beschreibbar', is_writable($ablage) ? 'OK' : 'FEHLER', is_writable($ablage) ? 'ja' : 'nein');
} else {
    punkt('../storage', 'INFO', 'nicht vorhanden (nur Info; der Server legt es selbst an, wenn er schreiben darf)');
    punkt('Ordner neben dem Skript beschreibbar', 'INFO', is_writable(__DIR__ . '/..') ? 'ja' : 'nein');
}
$tmpName = null;
$tmp = @tempnam(sys_get_temp_dir(), 'bvp');
$tmpOk = false;
if (is_string($tmp)) {
    $f = @fopen($tmp, 'wb');
    if ($f !== false) {
        $tmpOk = fwrite($f, 'probe') === 5;
        fclose($f);
    }
    $tmpOk = $tmpOk && @file_get_contents($tmp) === 'probe';
    @unlink($tmp);
    $tmpOk = $tmpOk && !file_exists($tmp);
}
punkt('Temp-Datei schreiben, lesen, löschen', $tmpOk ? 'OK' : 'FEHLER', $tmpOk ? 'ja' : 'nein');

// --- timing of whole-state delivery ------------------------------------------------------------------------------

abschnitt('Zeitmessung „ganzen Bestand ausliefern“');
$t = hrtime(true);
$daten = [];
for ($i = 0; $i < 24000; $i++) {
    $daten[] = ['id' => $i, 'name' => 'Eintrag ' . $i . str_repeat('x', 120), 'betrag' => $i * 1.25, 'aktiv' => $i % 2 === 0];
}
$aufbau = (hrtime(true) - $t) / 1e9;
$t = hrtime(true);
$json = json_encode($daten, JSON_THROW_ON_ERROR);
$kodieren = (hrtime(true) - $t) / 1e9;
$t = hrtime(true);
$zurueck = json_decode($json, true, 512, JSON_THROW_ON_ERROR);
$dekodieren = (hrtime(true) - $t) / 1e9;
punkt('JSON-Größe', 'INFO', mib(strlen($json)));
punkt('json_encode', 'INFO', ms($kodieren));
punkt('json_decode', 'INFO', ms($dekodieren));
unset($daten, $json, $zurueck);

$t = hrtime(true);
$block = str_repeat(random_bytes(1048576), 10);
$b64 = base64_encode($block);
$hash = hash('sha256', $block);
$bytes = (hrtime(true) - $t) / 1e9;
punkt('Base64 + SHA-256 über 10 MiB', 'INFO', ms($bytes));
unset($block, $b64, $hash);
$gesamt = $aufbau + $kodieren + $dekodieren + $bytes;
$spitze = memory_get_peak_usage(true);
punkt('Spitzen-Speicher', $ml !== -1 && $spitze > $ml * 0.8 ? 'WARNUNG' : 'OK', mib($spitze));
punkt('Gesamtdauer der Messung', $met !== 0 && $gesamt > $met * 0.5 ? 'WARNUNG' : 'OK', ms($gesamt));

$kopf = 'Umgebungsprüfung, ' . gmdate('Y-m-d H:i') . ' UTC. Diese Datei danach vom Server LÖSCHEN.';
ausgeben($cli, $zeilen, $werte, $kopf);
if (!$cli && isset($folgeAdresse)) {
    echo "\n<p>Cookie-Test abschließen: <a href=\"" . htmlspecialchars($folgeAdresse, ENT_QUOTES, 'UTF-8') . "\">zweiter Aufruf (Schritt 2)</a></p>";
}
