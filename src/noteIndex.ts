import { Card, linkKey } from "./card";

/** Every note's card, kept in memory and findable by story and by day created. */
export class NoteIndex {
  private cards = new Map<string, Card>();
  private byStory = new Map<string, Set<string>>();
  private byDay = new Map<string, Set<string>>();
  ready = false;

  get size() {
    return this.cards.size;
  }

  get(path: string): Card | undefined {
    return this.cards.get(path);
  }

  set(card: Card) {
    this.remove(card.path);
    this.cards.set(card.path, card);
    for (const s of card.stories) add(this.byStory, s, card.path);
    add(this.byDay, card.created, card.path);
  }

  remove(path: string) {
    const old = this.cards.get(path);
    if (!old) return;
    this.cards.delete(path);
    for (const s of old.stories) drop(this.byStory, s, path);
    drop(this.byDay, old.created, path);
  }

  clear() {
    this.cards.clear();
    this.byStory.clear();
    this.byDay.clear();
  }

  all(): IterableIterator<Card> {
    return this.cards.values();
  }

  /** Notes linked to a story, by the story's name. */
  forStory(name: string): Card[] {
    return this.pick(this.byStory.get(linkKey(name)));
  }

  createdOn(day: string): Card[] {
    return this.pick(this.byDay.get(day));
  }

  private pick(paths: Set<string> | undefined): Card[] {
    return [...(paths ?? [])].map((p) => this.cards.get(p)!);
  }
}

function add(map: Map<string, Set<string>>, key: string, path: string) {
  const set = map.get(key);
  if (set) set.add(path);
  else map.set(key, new Set([path]));
}

function drop(map: Map<string, Set<string>>, key: string, path: string) {
  const set = map.get(key);
  set?.delete(path);
  if (set?.size === 0) map.delete(key);
}
