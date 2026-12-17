// Scans for versions BDRC's editions API gives no scan link for: typed e-texts. The printed
// book they were typed from often has scans on BDRC, under another id; this finds them, read
// straight from BDRC like the Deduplicator's scans.
import { fetchJsonLd, findNode, numberIn } from '@/features/dedup/api/scans';
import type { TextVersion } from '../types';

const VOLUMES_QUERY = 'https://ldspdi.bdrc.io/query/table/volumesForInstance';

/** One volume of a scanned book. */
export interface ScanVolume {
  /** Its image group (`I2KG209246`). */
  id: string;
  /** Its number in the book; null when BDRC gives none. */
  number: number | null;
}

export interface BookScans {
  /** The scanned book (`W2KG763`). */
  repId: string;
  /** Its volumes, in order. */
  volumes: ScanVolume[];
  /** The volume the text is in; null when that cannot be told (one is then chosen by hand). */
  group: string | null;
}

// The most BDRC's query service gives at once (it refuses 1000).
const VOLUMES_PAGE = 500;

interface VolumesPage {
  numberOfPages?: number;
  results?: { bindings?: { volid?: { value?: string }; volnum?: { value?: string } }[] };
}

/** A scanned book's volumes and their numbers (one request for up to 500); none when it has no scans. */
async function volumesOf(instance: string, signal?: AbortSignal): Promise<ScanVolume[]> {
  const rows: NonNullable<NonNullable<VolumesPage['results']>['bindings']> = [];
  for (let page = 1; ; page++) {
    const query = `R_RES=bdr:${encodeURIComponent(instance)}&format=json&pageSize=${VOLUMES_PAGE}&pageNumber=${page}`;
    const res = await fetch(`${VOLUMES_QUERY}?${query}`, { signal });
    if (!res.ok) throw new Error(`BDRC volumes: ${res.status}`);
    const data = (await res.json()) as VolumesPage;
    rows.push(...(data.results?.bindings ?? []));
    if (page >= (data.numberOfPages ?? 1)) break;
  }
  return rows
    .map((row) => {
      const id = row.volid?.value?.split('/').pop() ?? '';
      const number = Number(row.volnum?.value);
      return { id, number: Number.isInteger(number) ? number : null };
    })
    .filter((v) => /^[A-Za-z0-9_-]+$/.test(v.id))
    .sort((a, b) => (a.number ?? Infinity) - (b.number ?? Infinity));
}

/** The scanned copies (`W…`) BDRC lists for a book (`MW…`). */
async function scannedCopiesOf(mwId: string, signal?: AbortSignal): Promise<string[]> {
  const graph = await fetchJsonLd(encodeURIComponent(mwId), signal);
  const node = findNode(graph, (n) => 'instanceHasReproduction' in n);
  const raw = node?.instanceHasReproduction;
  const list = Array.isArray(raw) ? raw : [raw];
  return list
    .map((x) => (typeof x === 'string' ? x : (x as { '@id'?: string } | undefined)?.['@id']) ?? '')
    .map((id) => id.replace(/^bdr:/, ''))
    .filter((id) => /^W[A-Za-z0-9_-]+$/.test(id));
}

/**
 * The e-text volume a version's text is in, from its `volume_id`:
 * `IE2KG763_VE1ER1480_1_tei` → `VE1ER1480`, `IE1KG4275_VE1KG4275_002_1_tei` → `VE1KG4275_002`,
 * `IE3KG218-VE1ER33` → `VE1ER33`.
 */
export function etextVolumeOf(volumeId: string | null): string | null {
  const m = volumeId ? /(?:^|[_-])(VE[0-9A-Z]+(?:_\d{3})?)(?=_|$)/.exec(volumeId) : null;
  return m ? m[1] : null;
}

/** Where an e-text version's scans are: its book's scanned copy, and the volume it is in. */
export async function findBookScans(version: TextVersion, signal?: AbortSignal): Promise<BookScans | null> {
  const book = version.collection?.bdrcId;
  if (!book) return null;
  // A book `MW…` usually has its scans as `W…`; otherwise its record names them.
  const guess = book.replace(/^MW/, 'W');
  let repId = guess;
  let volumes = await volumesOf(guess, signal);
  if (volumes.length === 0) {
    for (const copy of await scannedCopiesOf(book, signal)) {
      if (copy === guess) continue;
      volumes = await volumesOf(copy, signal);
      repId = copy;
      if (volumes.length > 0) break;
    }
  }
  if (volumes.length === 0) return null;
  if (volumes.length === 1) return { repId, volumes, group: volumes[0].id };
  // Several volumes: the one numbered as the e-text's volume.
  const etextVolume = etextVolumeOf(version.inVolume.volume_id);
  const number = etextVolume ? numberIn(await fetchJsonLd(etextVolume, signal), 'volumeNumber') : null;
  const group = volumes.find((v) => v.number != null && v.number === number)?.id ?? null;
  return { repId, volumes, group };
}
