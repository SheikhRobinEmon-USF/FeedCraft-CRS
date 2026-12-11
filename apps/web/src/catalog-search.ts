import { catalog } from "./rank";

const normalize = (query: string) => query.trim().toLowerCase().replace(/\s+/g, " ");
const wordsOf = (value: string): string[] => value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const synonyms: Record<string, string[]> = {
  space: ["telescope", "observatory", "moon"],
  astronomy: ["telescope", "observatory", "moon"],
  biking: ["bicycle", "cyclist"],
  cycling: ["bicycle", "cyclist"],
  pottery: ["potter", "clay"],
  ceramics: ["ceramic", "clay"],
  woodworking: ["carpenter", "woodcut"],
  rail: ["train", "tram"],
  robotics: ["robot", "drone"],
  shore: ["coastline", "shore", "surf"],
  stargazing: ["telescope", "observatory", "sky"],
  weavings: ["weaver", "handloom"],
};

const index = catalog.map((clip) => ({
  clip,
  searchable: normalize(`${clip.title} ${clip.genres.join(" ")} ${clip.description}`),
  titleWords: clip.title.split(" "),
  fields: [wordsOf(clip.title), wordsOf(clip.genres.join(" ")), wordsOf(clip.description)],
}));

export function searchCatalog(query: string, genre: string) {
  const term = normalize(query);
  return index.filter(({ clip, searchable }) =>
    (!genre || clip.genres.includes(genre)) && searchable.includes(term)).map(({ clip }) => clip);
}

export function searchRelatedClips(query: string, genre: string) {
  if (normalize(query).length > 80) return [];
  const tokens = [...new Set(wordsOf(query))];
  if (!tokens.length) return [];
  const groups = tokens.map((token) => [token, ...(Object.hasOwn(synonyms, token) ? synonyms[token] : [])]);
  return index.flatMap(({ clip, fields }) => {
    if (genre && !clip.genres.includes(genre)) return [];
    let score = 0;
    for (const group of groups) {
      const field = fields.findIndex((words) => group.some((word) => words.includes(word)));
      if (field === -1) return [];
      score += fields.length - field;
    }
    return [{ clip, score }];
  }).sort((a, b) => b.score - a.score || (a.clip.id < b.clip.id ? -1 : 1)).map(({ clip }) => clip);
}

function oneEdit(first: string, second: string): boolean {
  if (Math.abs(first.length - second.length) > 1 || first === second) return false;
  if (first.length > second.length) return oneEdit(second, first);
  let i = 0;
  while (i < first.length && first[i] === second[i]) i++;
  if (first.length < second.length) return first.slice(i) === second.slice(i + 1);
  if (first.slice(i + 1) === second.slice(i + 1)) return true;
  return first[i] === second[i + 1] && first[i + 1] === second[i] &&
    first.slice(i + 2) === second.slice(i + 2);
}

export function catalogRecovery(query: string, genre: string) {
  const term = normalize(query);
  let suggestedQuery: { query: string; count: number } | undefined;
  if (term.length >= 4 && term.length <= 80) {
    const words = term.split(" ").length;
    const checked = new Set<string>();
    for (const { clip, titleWords } of index) {
      if (genre && !clip.genres.includes(genre)) continue;
      for (let start = 0; start + words <= titleWords.length; start++) {
        const phrase = titleWords.slice(start, start + words).join(" ");
        const normalized = normalize(phrase);
        if (checked.has(normalized) || !oneEdit(term, normalized)) continue;
        checked.add(normalized);
        const count = searchCatalog(phrase, genre).length;
        if (count > (suggestedQuery?.count ?? 0)) suggestedQuery = { query: phrase, count };
      }
    }
  }
  const inGenre = searchRelatedClips(query, genre);
  const related = genre && !inGenre.length ? searchRelatedClips(query, "") : inGenre;
  return {
    suggestedQuery,
    allGenresCount: genre ? searchCatalog(query, "").length : 0,
    browseCount: searchCatalog("", genre).length,
    relatedCount: related.length,
    relatedGenre: related === inGenre ? genre : "",
  };
}
