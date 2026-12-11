import { describe, expect, it } from "vitest";
import { catalogRecovery, searchCatalog, searchRelatedClips } from "./catalog-search";

// Each expected clip is based on its catalog title, genre tags, or subject.
const recoverable = [
  ["oasis road", "Food", "Oasis Road"],
  ["copper traces", "Travel", "Copper Traces"],
  ["apple tart", "Sports", "Apple Tart"],
  ["the yellow tram", "Food", "The Yellow Tram"],
  ["under the ice", "Technology", "Under the Ice"],
  ["window to the alps", "Food", "Window to the Alps"],
  ["space documentary", "Food", "Dome After Dark"],
  ["astronomy science", "Science", "Deep Listening"],
  ["stargazing technology", "Technology", "Stars on Sensor"],
  ["pottery culture", "Culture", "Clay in Motion"],
  ["cycling documentary", "Documentary", "Spoke by Spoke"],
  ["rail travel", "Travel", "The Yellow Tram"],
  ["robotics art", "Art", "Pick and Place"],
  ["woodworking architecture", "Architecture", "The Wooden Hull"],
  ["weavings documentary", "Documentary", "Color in the Loom"],
  ["ceramics science", "Science", "Shards in the Sand"],
  ["oasis raod", "Travel", "Oasis Road"],
  ["nortern current", "Nature", "Northern Current"],
  ["applle tart", "Food", "Apple Tart"],
  ["crater ligth", "", "Crater Light"],
] as const;

describe("catalog zero-result recovery", () => {
  it("recovers relevant clips for at least 16 of 20 seeded searches", () => {
    const recovered = recoverable.filter(([query, genre, expected]) => {
      expect(searchCatalog(query, genre), query).toEqual([]);
      const choices = catalogRecovery(query, genre);
      const candidateTitles = [
        ...(choices.allGenresCount ? searchCatalog(query, "") : []),
        ...(choices.suggestedQuery ? searchCatalog(choices.suggestedQuery.query, genre) : []),
        ...(choices.relatedCount ? searchRelatedClips(query, choices.relatedGenre) : []),
      ].slice(0, 12).map((clip) => clip.title);
      return candidateTitles.includes(expected);
    });
    const missed = recoverable.filter((scenario) => !recovered.includes(scenario));
    expect(recovered.length, `Missed: ${missed.map(([query]) => query).join(", ")}`).toBeGreaterThanOrEqual(16);
    expect(missed).toEqual([]);
  });

  it.each(["orbital dinosaur wedding", "zzzzqqqq", "oasis road unicorn"])(
    "reports an unmatched query without suggesting unrelated clips (%s)",
    (query) => {
      expect(catalogRecovery(query, "Travel")).toMatchObject({
        suggestedQuery: undefined, allGenresCount: 0, relatedCount: 0,
      });
    },
  );

  it("ranks title matches ahead of description matches and breaks ties reproducibly", () => {
    const matches = searchRelatedClips("blue", "");
    expect(matches.slice(0, 3).map((clip) => clip.id)).toEqual(["blue-break", "blue-hour", "blue-hour-road"]);
    expect(searchRelatedClips("blue", "")).toEqual(matches);
  });
});
