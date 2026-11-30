<?php

declare(strict_types=1);

namespace Buergerverein\Server;

/** ECDSA P-256 request signatures (openssl). The server only ever holds public keys. */
final class Pruefer
{
    public const PRAEFIX = 'bv-anfrage:1';

    /** The exact text a device signs (UTF-8, LF separated). */
    public static function kanonisch(string $methode, string $pfadMitAbfrage, string $koerperSha256, string $zaehler, string $einmalwert): string
    {
        return implode("\n", [self::PRAEFIX, $methode, $pfadMitAbfrage, $koerperSha256, $zaehler, $einmalwert]);
    }

    /** Accepts a PEM or base64 (standard or URL-safe) SPKI; returns base64 DER of a valid P-256 public key, else null. */
    public static function schluesselNormalisieren(string $eingabe): ?string
    {
        if (strlen($eingabe) > 1024) {
            return null;
        }
        $b = preg_replace('/-----(BEGIN|END) PUBLIC KEY-----|\s+/', '', $eingabe);
        if ($b === null || $b === '') {
            return null;
        }
        $der = self::base64($b);
        if ($der === null || strlen($der) < 60 || strlen($der) > 200) {
            return null;
        }
        $schluessel = openssl_pkey_get_public(self::pem(base64_encode($der)));
        if ($schluessel === false) {
            return null;
        }
        $d = openssl_pkey_get_details($schluessel);
        if (!is_array($d) || ($d['type'] ?? null) !== OPENSSL_KEYTYPE_EC || ($d['ec']['curve_name'] ?? '') !== 'prime256v1') {
            return null;
        }
        return base64_encode($der);
    }

    public static function pem(string $base64Der): string
    {
        return "-----BEGIN PUBLIC KEY-----\n" . chunk_split($base64Der, 64, "\n") . "-----END PUBLIC KEY-----\n";
    }

    public static function fingerabdruck(string $base64Der): string
    {
        return hash('sha256', (string) base64_decode($base64Der, true));
    }

    /** Signature as DER or as raw r||s (64 bytes, what WebCrypto produces), base64 or base64url. */
    public static function signaturBytes(string $eingabe): ?string
    {
        if ($eingabe === '' || strlen($eingabe) > 256) {
            return null;
        }
        $roh = self::base64($eingabe);
        if ($roh === null) {
            return null;
        }
        if (strlen($roh) === 64) {
            return self::rawZuDer($roh);
        }
        if (strlen($roh) >= 8 && strlen($roh) <= 80 && $roh[0] === "\x30") {
            return $roh;
        }
        return null;
    }

    public static function pruefen(string $base64Der, string $daten, string $signaturDer): bool
    {
        $schluessel = openssl_pkey_get_public(self::pem($base64Der));
        if ($schluessel === false) {
            return false;
        }
        return openssl_verify($daten, $signaturDer, $schluessel, OPENSSL_ALGO_SHA256) === 1;
    }

    public static function rawZuDer(string $raw): string
    {
        $ganzzahl = static function (string $z): string {
            $z = ltrim($z, "\x00");
            if ($z === '' || ord($z[0]) > 0x7f) {
                $z = "\x00" . $z;
            }
            return "\x02" . chr(strlen($z)) . $z;
        };
        $inhalt = $ganzzahl(substr($raw, 0, 32)) . $ganzzahl(substr($raw, 32, 32));
        return "\x30" . chr(strlen($inhalt)) . $inhalt;
    }

    private static function base64(string $s): ?string
    {
        $s = strtr($s, '-_', '+/');
        $s = rtrim($s, '=');
        $r = base64_decode($s . str_repeat('=', (4 - strlen($s) % 4) % 4), true);
        return $r === false ? null : $r;
    }
}
