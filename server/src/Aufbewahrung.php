<?php

declare(strict_types=1);

namespace Buergerverein\Server;

/**
 * Which full states (Vollstaende) to keep: the newest 4 days, of the 4 newest weeks the newest of each,
 * of the 12 newest months the newest of each (at most 20 files). An id is the day `JJJJ-MM-TT`; periods
 * without a full state do not count, so a quiet club keeps its history. The newest one is always kept.
 */
final class Aufbewahrung
{
    public const TAGE = 4;
    public const WOCHEN = 4;
    public const MONATE = 12;

    /**
     * @param list<string> $ids day ids
     * @return array{behalten:list<string>,loeschen:list<string>,taeglich:list<string>}
     */
    public static function auswaehlen(array $ids): array
    {
        $ids = array_values(array_unique($ids));
        rsort($ids, SORT_STRING); // newest first
        $taeglich = array_slice($ids, 0, self::TAGE);
        $behalten = $taeglich;
        foreach ([['o-W', self::WOCHEN], ['Y-m', self::MONATE]] as [$format, $anzahl]) {
            $gesehen = [];
            foreach ($ids as $id) {
                $periode = (new \DateTimeImmutable($id . ' 12:00:00', new \DateTimeZone('UTC')))->format($format);
                if (isset($gesehen[$periode])) {
                    continue;
                }
                if (count($gesehen) >= $anzahl) {
                    break;
                }
                $gesehen[$periode] = true;
                $behalten[] = $id; // the first of a period is its newest (newest first)
            }
        }
        $behalten = array_values(array_unique($behalten));
        rsort($behalten, SORT_STRING);
        return ['behalten' => $behalten, 'loeschen' => array_values(array_diff($ids, $behalten)), 'taeglich' => $taeglich];
    }
}
