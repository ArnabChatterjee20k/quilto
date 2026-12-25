import { beforeAll, expect, it } from "vitest";
import type { CollageChoices } from "../src/collage-choices.ts";
import { startingChoices, withoutPhotos } from "../src/collage-choices.ts";
import type { CollageKeeping, createCollageKeeping, OpenedWithPictures } from "../src/collage-keeping.ts";
import type { OpenedPicture, OtherCollage } from "../src/keeping-worker.ts";
import { buildKeeping, keepingIn, ModelBrowser, ModelFile, ModelPage, randomFrom } from "./browser-model.ts";

beforeAll(buildKeeping, 60_000);

/** What the page of Quilto does with keeping, without anything to see. */
class Person {
  readonly page: ModelPage;
  readonly keeping: CollageKeeping;
  choices: CollageChoices = startingChoices;
  others: readonly OtherCollage[] = [];
  hasOpened = false;
  /** Where the page goes next. */
  isLeaving = false;
  /** By id. Each original has a number of its own in it. */
  readonly files = new Map<string, ModelFile>();
  #undo: CollageChoices | undefined;
  #everAdded = 0;
  readonly #world: World;

  constructor(world: World, page: ModelPage) {
    [this.#world, this.page] = [world, page];
    const { createCollageKeeping: create } = keepingIn<{ createCollageKeeping: typeof createCollageKeeping }>(page);
    this.keeping = create((id) => this.files.get(id)?.name ?? "", () => undefined, () => {}, (others) => (this.others = others), () => {});
    void this.keeping.open(() => {}, (late) => this.#openLate(late)).then((opened) => {
      this.hasOpened = true;
      world.seen[opened.isStillOpening ? "startedWithout" : opened.choices ? "opened" : "startedEmpty"]++;
      this.#show(opened);
    });
  }

  #show({ choices, pictures }: { readonly choices?: CollageChoices; readonly pictures: readonly OpenedPicture[] }): void {
    if (!choices) return;
    for (const { id, file } of pictures) {
      if (file) this.files.set(id, file as unknown as ModelFile);
      this.#everAdded = Math.max(this.#everAdded, Number(id.split("-")[1]) + 1);
    }
    this.#undo = undefined;
    this.#change(choices);
  }

  /** As `openLate` in main.ts. */
  #openLate(late: OpenedWithPictures): (() => void) | undefined {
    if (this.isLeaving) return undefined;
    if (late.choices) this.#world.seen.late++;
    return () => {
      if (this.choices.photoIds.length === 0 && !this.#undo?.photoIds.length) return this.#show(late);
      if (late.choices) void this.keeping.startAnew();
      this.keeping.noteChange(this.choices, false, true);
    };
  }

  #change(choices: CollageChoices): void {
    this.choices = choices;
    this.keeping.noteChange(choices, false, this.#undo !== undefined);
  }

  change(choices: Partial<CollageChoices>): void {
    this.#undo = this.choices;
    this.#change({ ...this.choices, ...choices });
  }

  #keep(kind: "photo" | "image"): string {
    const id = `${kind}-${this.#everAdded++}`;
    const file = new ModelFile([`original ${++this.#world.fileCount}`], `${id}.jpg`, { type: "image/jpeg", lastModified: 1000 });
    this.files.set(id, file);
    // The small copy is made meanwhile.
    this.page.browser.later(this.page, this.#world.random() * 60, () => this.keeping.addPicture(id, { width: 4, height: 4, sample: { width: 1, height: 1, pixels: new Uint8ClampedArray(4) }, ...(kind === "photo" && { small: new Uint8Array([0xff]) }) }, file as unknown as File));
    return id;
  }

  add(count: number): void {
    this.change({ photoIds: [...this.choices.photoIds, ...Array.from({ length: count }, () => this.#keep("photo"))] });
  }

  /** It is in the collage until it is clear that it can't be opened. */
  addBroken(): void {
    const id = `photo-${this.#everAdded++}`;
    this.#change({ ...this.choices, photoIds: [...this.choices.photoIds, id] });
    this.page.browser.later(this.page, 5, () => {
      if (this.#undo?.photoIds.includes(id)) this.#undo = this.#without([id], this.#undo);
      if (this.choices.photoIds.includes(id)) this.#change(this.#without([id]));
    });
  }

  remove(ids: readonly string[]): void {
    for (const id of ids) this.#world.letGo(this.files.get(id));
    this.change(this.#without(ids));
  }

  /** The image behind goes with the last photo. */
  #without(ids: readonly string[], from = this.choices): CollageChoices {
    const choices = withoutPhotos(from, new Set(ids));
    if (choices.photoIds.length > 0) return choices;
    this.#letGoOfImage(from);
    return { ...choices, background: startingChoices.background };
  }

  #letGoOfImage({ background } = this.choices): void {
    if (background.kind === "image") this.#world.letGo(this.files.get(background.imageId));
  }

  putImageBehind(): void {
    this.#letGoOfImage();
    this.change({ background: { kind: "image", imageId: this.#keep("image"), fit: "cover", blur: 0, color: [1, 1, 1, 1], grain: 0 } });
  }

  undo(): void {
    if (!this.#undo) return;
    const now = this.choices;
    // What the last step brought goes, and may be the person's wish for good.
    const [before, after] = [new Set(this.#undo.photoIds), now.photoIds];
    for (const id of after) if (!before.has(id)) this.#world.letGo(this.files.get(id));
    this.#letGoOfImage();
    const undo = this.#undo;
    this.#undo = now;
    this.#change(undo);
  }
}

class World {
  readonly random: () => number;
  readonly browser: ModelBrowser;
  fileCount = 0;
  /** Originals that the person removed at some time. Everything else must stay. */
  readonly #wentAway = new Set<string>();
  /** Originals that were stored. */
  readonly #wasStored = new Set<string>();
  readonly tabs: { readonly storage: Map<string, string>; person: Person }[] = [];
  readonly log: string[] = [];
  readonly seen = { opened: 0, startedEmpty: 0, startedWithout: 0, late: 0, notes: 0, takenOut: 0, stored: 0 };

  constructor(seed: number, isWebKit: boolean) {
    this.random = randomFrom(seed);
    this.browser = new ModelBrowser(this.random, isWebKit);
    this.browser.onStored = () => this.look();
  }

  pick<Item>(items: readonly Item[]): Item {
    return items[Math.floor(this.random() * items.length)]!;
  }

  letGo(file: ModelFile | undefined): void {
    if (file) this.#wentAway.add(new TextDecoder().decode(file.bytes));
  }

  #originals(): Map<string, string> {
    return new Map([...this.browser.stores.originals.values()].map(({ key, value }) => [new TextDecoder().decode((value as ModelFile).bytes), String(key)]));
  }

  /** After everything that is stored. */
  look(): void {
    const originals = this.#originals();
    for (const original of originals.keys()) this.#wasStored.add(original);
    for (const original of this.#wasStored) if (!this.#wentAway.has(original) && !originals.has(original)) throw new Error(`${original} is gone`);
    this.seen.stored = this.#wasStored.size;
    this.seen.takenOut += [...this.browser.stores.pictures.values()].some(({ key }) => key[0] === "from a note") ? 1 : 0;
  }

  /** Two photos can have had the same id. */
  lookForMixedUp(): void {
    for (const { person } of this.tabs) {
      const id = person.keeping.collageId;
      if (person.hasOpened && !person.isLeaving && id) for (const photoId of person.choices.photoIds) {
        const [stored, shown] = [this.browser.stores.originals.get(JSON.stringify([id, photoId]))?.value as ModelFile | undefined, person.files.get(photoId)];
        if (stored && shown && this.#textOf(stored) !== this.#textOf(shown)) throw new Error(`${this.#textOf(shown)} is shown, but ${this.#textOf(stored)} is stored`);
      }
    }
  }

  readonly #textOf = ({ bytes }: ModelFile) => new TextDecoder().decode(bytes);

  /** Every original that wasn't removed is also in its collage, or nobody would find it. */
  lookForLeftOut(): void {
    const taken = new Set([...this.browser.stores.pictures.values()].flatMap(({ key, value }) => (key[0] === "from a note" && value === "all" ? [key[1]] : [])));
    for (const [original, key] of this.#originals()) {
      if (this.#wentAway.has(original)) continue;
      const [collageId, id] = key.split(",");
      const data = (this.browser.stores.collages.get(JSON.stringify(collageId))?.value as { data: Uint8Array | ModelFile } | undefined)?.data;
      const { choices } = JSON.parse(new TextDecoder().decode(data instanceof Uint8Array ? data : data?.bytes ?? new TextEncoder().encode(`{"choices":{"photoIds":[]}}`))) as { choices: CollageChoices };
      const isThere = choices.photoIds.includes(id!) || (choices.background.kind === "image" && choices.background.imageId === id);
      if (!isThere || taken.has(collageId)) throw new Error(`${original} is stored, but no collage shows it`);
    }
  }

  open(storage = new Map<string, string>()): void {
    // Every few visits, the storage takes longer than the page waits.
    const isSlow = this.random() < 0.3;
    this.browser.answersAfter = () => (isSlow ? 5000 + this.random() * 6000 : this.random() * 60);
    this.log.push(`open${isSlow ? " slowly" : ""}${storage.size > 0 ? " again" : ""}`);
    const page = new ModelPage(this.browser, storage);
    const tab = { storage, person: new Person(this, page) };
    page.onReload = () => void this.browser.later(undefined, 0, () => page.isGone || this.leave(tab, true));
    for (const other of this.tabs) if (other.person.page.isVisible) other.person.page.setVisible(false);
    this.tabs.push(tab);
  }

  leave(tab: (typeof this.tabs)[number], opensAgain: boolean): void {
    this.log.push("leave");
    tab.person.page.go();
    this.seen.notes += [...this.browser.saved.keys()].filter((key) => key.startsWith("left-choices-")).length;
    this.tabs.splice(this.tabs.indexOf(tab), 1);
    if (opensAgain) this.open(tab.storage);
  }

  /** One thing that somebody does. */
  act(): void {
    if (this.tabs.length === 0) return this.open();
    const tab = this.tabs.find(({ person }) => person.page.isVisible) ?? this.pick(this.tabs);
    const { person } = tab;
    const { photoIds } = person.choices;
    const actions: Record<string, () => void> = {
      leave: () => this.leave(tab, false),
      reload: () => this.leave(tab, true),
      "another tab": () => this.tabs.length < 3 && this.open(),
      switch: () => {
        const next = this.pick(this.tabs);
        if (next === tab) return;
        // The one that comes to the front can hear of it first.
        const both = [() => tab.person.page.setVisible(false), () => next.person.page.setVisible(true)];
        for (const tell of this.random() < 0.5 ? both : both.toReversed()) tell();
      },
    };
    if (person.hasOpened && !person.isLeaving) Object.assign(actions, {
      add: () => person.add(1 + Math.floor(this.random() * 3)),
      "add more": () => person.add(1),
      "add a broken one": () => person.addBroken(),
      layout: () => person.change({ margin: Math.floor(this.random() * 50) }),
      "layout twice": () => {
        person.change({ margin: 10 });
        person.change({ margin: Math.floor(this.random() * 50) });
      },
      remove: () => photoIds.length > 0 && person.remove([this.pick(photoIds)]),
      "remove all": () => this.random() < 0.3 && person.remove(photoIds),
      image: () => photoIds.length > 0 && person.putImageBehind(),
      undo: () => person.undo(),
      new: () => this.#leaveFor(person),
      "one of the others": () => {
        const free = person.others.filter(({ isOpen, isDeleted }) => !isOpen && !isDeleted);
        if (free.length > 0) this.#leaveFor(person, this.pick(free).id);
      },
      "ask for the others": () => person.keeping.listOthers(),
    });
    // Mostly somebody stays in one tab and comes back to it.
    const rare = ["leave", "another tab", "new", "remove all", "one of the others"];
    const names = Object.keys(actions);
    const name = this.pick([...names, ...names.filter((one) => !rare.includes(one)), ...names.filter((one) => ["reload", "add", "layout", "add a broken one"].includes(one))]);
    this.log.push(name);
    actions[name]!();
  }

  #leaveFor(person: Person, id?: string): void {
    person.isLeaving = true;
    const go = () => !person.page.isGone && person.keeping.leaveFor(id);
    void person.keeping.whenKept(() => false).then(go); // "Leave anyway" isn't pressed here.
  }
}

/** Plays one row of random visits. */
async function play(seed: number, isWebKit: boolean, acts: number): Promise<World> {
  const world = new World(seed, isWebKit);
  try {
    for (let i = 0; i < acts; i++) {
      world.act();
      // Often at once, sometimes until everything is kept, and sometimes until a slow storage answers.
      const wait = world.random();
      await world.browser.pass(wait < 0.4 ? world.random() * 5 : wait < 0.7 ? world.random() * 600 : wait < 0.93 ? 3000 : 14_000);
      if (wait >= 0.93) world.lookForMixedUp();
    }
    while (world.tabs.length > 0) world.leave(world.tabs[0]!, false);
    // A quiet visit in which everything can settle.
    world.open();
    await world.browser.pass(30_000);
    world.leave(world.tabs[0]!, false);
    await world.browser.pass(1000);
    world.look();
    world.lookForLeftOut();
  } catch (error) {
    throw new Error(`Seed ${seed}: ${(error as Error).message}\n${world.log.join(", ")}`, { cause: error });
  }
  return world;
}

for (const [name, isWebKit] of [["WebKit", true], ["another browser", false]] as const)
  it(`no original is ever gone that the person didn't remove, in any order of things in ${name}`, async () => {
    const all = { opened: 0, startedEmpty: 0, startedWithout: 0, late: 0, notes: 0, takenOut: 0, stored: 0 };
    for (let seed = 1; seed <= Number(process.env.SEEDS ?? 130); seed++) {
      const { seen } = await play(seed, isWebKit, 40);
      for (const key of Object.keys(all) as (keyof typeof all)[]) all[key] += seen[key];
    }
    if (process.env.SEEDS) console.log(name, all);
    // Otherwise nothing much was tried.
    expect(Math.min(all.opened, all.startedEmpty, all.startedWithout, all.late, all.stored)).toBeGreaterThan(20);
    if (isWebKit) expect(Math.min(all.notes, all.takenOut)).toBeGreaterThan(5);
  }, process.env.SEEDS ? 600_000 : undefined);
