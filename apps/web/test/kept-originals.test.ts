import { beforeAll, expect, it } from "vitest";
import type { CollageChoices } from "../src/collage-choices.ts";
import { startingChoices, withoutPhotos } from "../src/collage-choices.ts";
import type { CollageKeeping, createCollageKeeping, OpenedWithPictures, PageThatStays } from "../src/collage-keeping.ts";
import type { OpenedPicture, OtherCollage } from "../src/keeping-worker.ts";
import { buildKeeping, keepingIn, ModelBrowser, ModelFile, ModelPage, randomFrom } from "./browser-model.ts";

beforeAll(buildKeeping, 60_000);

const smallPicture = () => ({ width: 4, height: 4, sample: { width: 1, height: 1, pixels: new Uint8ClampedArray(4) } });

/** What the page of Quilto does with keeping, without anything to see. */
class Person {
  readonly page: ModelPage;
  readonly keeping: CollageKeeping;
  choices: CollageChoices = startingChoices;
  others: readonly OtherCollage[] = [];
  hasOpened = false;
  /** The page goes on without the storage, which may still answer. */
  isWaiting = false;
  /** Where the page goes next. */
  isLeaving = false;
  /** By id. Each original has a number of its own in it. */
  readonly files = new Map<string, ModelFile>();
  /** Photos and images that are open. */
  readonly #isOpen = new Set<string>();
  #undo: CollageChoices | undefined;
  #everAdded = 0;
  readonly #world: World;

  constructor(world: World, page: ModelPage) {
    [this.#world, this.page] = [world, page];
    const { createCollageKeeping: create } = keepingIn<{ createCollageKeeping: typeof createCollageKeeping }>(page);
    this.keeping = create((id) => this.files.get(id)?.name ?? "", () => undefined, () => {}, (others) => (this.others = others), () => {}, () => {});
    void this.keeping.open(() => {}, (late) => this.#openLate(late), this.#staying()).then((opened) => {
      this.hasOpened = true;
      this.isWaiting = opened.isStillOpening === true;
      world.seen[opened.isStillOpening ? "startedWithout" : opened.choices ? "opened" : "startedEmpty"]++;
      this.#show(opened);
    });
  }

  /** Leaving now would cost photos. */
  get wouldLose(): boolean {
    return !this.isLeaving && this.choices.photoIds.length > 0 && this.keeping.isUnkept;
  }

  /** As in main.ts. */
  #staying(): PageThatStays {
    const wouldLose = () => this.wouldLose;
    return {
      sayNotLoaded: () => false,
      loadAhead() {},
      untilShowable: () => undefined,
      get wouldLose() { return wouldLose(); },
      picturesNow: () => [...this.#isOpen].filter((id) => [this.choices, this.#undo].some((choices) => choices && (choices.photoIds.includes(id) || (choices.background.kind === "image" && choices.background.imageId === id))))
        .map((id) => ({ id, file: this.files.get(id) as unknown as File, ...smallPicture() })),
      askAgain() {},
    };
  }

  #show({ choices, pictures, numbersUsed = 0 }: Pick<OpenedWithPictures, "choices" | "pictures" | "numbersUsed">): void {
    this.#everAdded = Math.max(this.#everAdded, numbersUsed);
    if (!choices) return;
    this.#world.compare(this.keeping.collageId, pictures);
    for (const { id, file } of pictures) {
      if (!file) continue;
      this.files.set(id, file as unknown as ModelFile);
      this.#isOpen.add(id);
    }
    this.#undo = undefined;
    this.#change(choices);
  }

  /** As `openLate` in main.ts. */
  #openLate(late: OpenedWithPictures): (() => void) | undefined {
    if (this.isLeaving) return undefined;
    if (late.choices) this.#world.seen.late++;
    this.isWaiting = false;
    return () => {
      if (this.choices.photoIds.length === 0 && !this.#undo?.photoIds.length) return this.#show(late);
      if (late.choices) void this.keeping.startAnew();
      this.keeping.noteChange(this.choices, false, true, false);
    };
  }

  #change(choices: CollageChoices): void {
    this.choices = choices;
    this.keeping.noteChange(choices, false, this.#undo !== undefined, false);
  }

  change(choices: Partial<CollageChoices>): void {
    this.#undo = this.choices;
    this.#change({ ...this.choices, ...choices });
  }

  #keep(kind: "photo" | "image", takes = this.#world.random() * 60): string {
    const id = `${kind}-${this.#everAdded++}`;
    const file = new ModelFile([`original ${++this.#world.fileCount}`], `${id}.jpg`, { type: "image/jpeg", lastModified: 1000 });
    this.files.set(id, file);
    // The small copy is made meanwhile.
    this.page.browser.later(this.page, takes, () => {
      this.#isOpen.add(id);
      this.keeping.addPicture(id, { ...smallPicture(), ...(kind === "photo" && { small: new Uint8Array([0xff]) }) }, file as unknown as File);
    });
    return id;
  }

  add(count: number): void {
    this.change({ photoIds: [...this.choices.photoIds, ...Array.from({ length: count }, () => this.#keep("photo"))] });
  }

  /** Undo is still about the step before. */
  addLargeWithoutStep(): void {
    this.#change({ ...this.choices, photoIds: [...this.choices.photoIds, this.#keep("photo", 6000)] });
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
  /** What was stored before the last time that something was. */
  #before = new Map<string, string>();
  readonly #lastShown = new Map<string, string>();
  #problem: string | undefined;
  /** Pages with photos to lose, which Back showed again. */
  readonly #cameBack = new Set<ModelPage>();
  /** One of them for which nothing changed meanwhile. */
  #mustStay: ModelPage | undefined;
  readonly #othersWereThere = new Set<ModelPage>();
  readonly tabs: { readonly storage: Map<string, string>; person: Person }[] = [];
  readonly log: string[] = [];
  readonly seen = { opened: 0, startedEmpty: 0, startedWithout: 0, late: 0, notes: 0, takenOut: 0, stored: 0, stayed: 0 };

  constructor(seed: number, isWebKit: boolean) {
    this.random = randomFrom(seed);
    this.browser = new ModelBrowser(this.random, isWebKit);
    this.browser.onStored = () => this.look();
  }

  get isWaiting(): boolean {
    return this.tabs.some(({ person }) => person.isWaiting && person.page.isVisible);
  }

  pick<Item>(items: readonly Item[]): Item {
    return items[Math.floor(this.random() * items.length)]!;
  }

  /** Notes which photo each one is that somebody sees now. */
  noteShown(): void {
    for (const { person } of this.tabs)
      if (person.hasOpened && !person.isLeaving) for (const id of person.choices.photoIds) {
        const file = person.files.get(id);
        if (file) this.#lastShown.set(`${person.keeping.collageId} ${id}`, this.#textOf(file));
      }
  }

  /** A photo that comes back is the one that was seen there last. */
  compare(collageId: string, pictures: readonly OpenedPicture[]): void {
    for (const { id, file } of pictures) {
      const last = this.#lastShown.get(`${collageId} ${id}`);
      if (!file || !last) continue;
      const now = this.#textOf(file as unknown as ModelFile);
      if (now !== last) this.#problem = `${now} came back in the place of ${last}`; // Thrown from here, nobody would hear of it.
    }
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
    for (const original of this.#wasStored) if (!this.#wentAway.has(original) && !originals.has(original) && !this.#wentWithItsCollage(original)) throw new Error(`${original} is gone`);
    this.#before = originals;
    this.seen.stored = this.#wasStored.size;
    this.seen.takenOut += [...this.browser.stores.pictures.values()].some(({ key }) => key[0] === "from a note") ? 1 : 0;
  }

  #choicesOf(collageId: string): CollageChoices {
    const data = (this.browser.stores.collages.get(JSON.stringify(collageId))?.value as { data: Uint8Array | ModelFile } | undefined)?.data;
    if (!data) return startingChoices;
    return (JSON.parse(new TextDecoder().decode(data instanceof Uint8Array ? data : data.bytes)) as { choices: CollageChoices }).choices;
  }

  /** An image, when somebody swapped all photos and left before one of the new ones was stored (#942). Then nothing of its collage can be shown. */
  #wentWithItsCollage(original: string): boolean {
    const [collageId, id] = this.#before.get(original)?.split(",") ?? [];
    const stored = new Set(this.#before.values());
    if (!id?.startsWith("image-") || this.#choicesOf(collageId!).photoIds.some((photoId) => stored.has(`${collageId},${photoId}`))) return false;
    if ([...this.#before].some(([other, key]) => key.startsWith(`${collageId},photo-`) && !this.#wentAway.has(other))) return false;
    this.#wentAway.add(original);
    return true;
  }

  /** Two photos can have had the same id. */
  lookForMixedUp(): void {
    if (this.#problem) throw new Error(this.#problem);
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
      const choices = this.#choicesOf(collageId!);
      const isThere = choices.photoIds.includes(id!) || (choices.background.kind === "image" && choices.background.imageId === id);
      if (!isThere || taken.has(collageId)) throw new Error(`${original} is stored, but no collage shows it`);
    }
  }

  /** Every few times, the storage takes longer than the page waits. */
  open(storage = new Map<string, string>(), isSlow = this.random() < 0.3): void {
    this.browser.answersAfter = () => (isSlow ? 6500 + this.random() * 5000 : this.random() * 60);
    this.log.push(`open${isSlow ? " slowly" : ""}${storage.size > 0 ? " again" : ""}`);
    const page = new ModelPage(this.browser, storage);
    const tab = { storage, person: new Person(this, page) };
    page.onReload = () => {
      if (page === this.#mustStay && !tab.person.isLeaving) this.#problem = "Back started anew and lost photos, though no other page was there";
      this.browser.later(undefined, 0, () => page.isGone || this.leave(tab, true));
    };
    for (const other of this.tabs) if (other.person.page.isVisible) other.person.page.setVisible(false);
    this.tabs.push(tab);
  }

  /** Its processes end at once, and no page hears of it. */
  killBrowser(): void {
    for (const { person: { page } } of this.tabs.splice(0)) page.kill();
  }

  /** Everything in it may go from now on. */
  #deleteOther(person: Person, other: OtherCollage): void {
    for (const [original, key] of this.#originals()) if (key.startsWith(`${other.id},`)) this.#wentAway.add(original);
    person.keeping.deleteOther(other);
  }

  leave(tab: (typeof this.tabs)[number], opensAgain: boolean): void {
    this.log.push("leave");
    tab.person.page.go();
    this.seen.notes += [...this.browser.saved.keys()].filter((key) => key.startsWith("left-choices-")).length;
    this.tabs.splice(this.tabs.indexOf(tab), 1);
    if (opensAgain) this.open(tab.storage);
  }

  /** To another address and Back, in WebKit. Another page can open the collage or a new one meanwhile. */
  async back(tab: (typeof this.tabs)[number], opensMeanwhile: boolean): Promise<void> {
    const { person, person: { page } } = tab;
    const { wouldLose } = person;
    this.log.push(`back${wouldLose ? " with photos to lose" : ""}`);
    this.noteShown();
    await page.goAway(this.random() < 0.3 ? 1 : 0);
    this.tabs.splice(this.tabs.indexOf(tab), 1);
    await this.browser.pass(this.random() < 0.5 ? 5 : 3000);
    if (opensMeanwhile) {
      this.open();
      const other = this.tabs.at(-1)!;
      await this.browser.pass(this.random() * 8000);
      if (this.random() < 0.7 && other.person.hasOpened && !other.person.isLeaving) other.person.change({ margin: 3 });
      await this.browser.pass(this.random() * 2000);
      if (this.random() < 0.7) this.leave(other, false);
    }
    for (const other of this.tabs) if (other.person.page.isVisible) other.person.page.setVisible(false);
    // What another page changed still counts when this is the second Back before the storage answered.
    if (opensMeanwhile || this.tabs.length > 0) this.#othersWereThere.add(page);
    this.tabs.push(tab);
    this.#mustStay = wouldLose && !this.#othersWereThere.has(page) ? page : undefined;
    page.comeBack();
    if (wouldLose) {
      this.seen.stayed++;
      this.#cameBack.add(page);
    }
  }

  /** After a while, a page that stayed has everything stored. */
  lookForUnkept(): void {
    for (const { person } of this.tabs) {
      if (!this.#cameBack.has(person.page) || !person.hasOpened || person.isLeaving || person.isWaiting) continue;
      for (const id of person.choices.photoIds) {
        const file = person.files.get(id);
        if (file && !this.browser.stores.originals.has(JSON.stringify([person.keeping.collageId, id]))) throw new Error(`${this.#textOf(file)} wasn't stored after Back`);
      }
    }
  }

  /** One thing that somebody does. */
  act(): void | Promise<void> {
    if (this.tabs.length === 0) return this.open();
    const tab = this.tabs.find(({ person }) => person.page.isVisible) ?? this.pick(this.tabs);
    const { person } = tab;
    const { photoIds } = person.choices;
    const actions: Record<string, () => unknown> = {
      leave: () => this.leave(tab, false),
      reload: () => this.leave(tab, true),
      "the browser is killed": () => this.killBrowser(),
      "another tab": () => this.tabs.length < 3 && this.open(),
      switch: () => {
        const next = this.pick(this.tabs);
        if (next === tab) return;
        // The one that comes to the front can hear of it first.
        const both = [() => tab.person.page.setVisible(false), () => next.person.page.setVisible(true)];
        for (const tell of this.random() < 0.5 ? both : both.toReversed()) tell();
      },
    };
    if (this.browser.isWebKit && person.hasOpened && !person.isLeaving && !person.isWaiting) Object.assign(actions, {
      back: () => this.back(tab, false),
      "back after another page": () => this.tabs.length < 3 && this.back(tab, true),
      "add and back": async () => {
        person.add(1 + Math.floor(this.random() * 3));
        await this.browser.pass(this.random() * 1500);
        if (this.tabs.includes(tab) && !person.isLeaving) await this.back(tab, this.random() < 0.15);
      },
    });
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
      "delete one of the others": () => {
        const free = person.others.filter(({ isOpen, isDeleted }) => !isOpen && !isDeleted);
        if (free.length > 0) this.#deleteOther(person, this.pick(free));
      },
      "remove the newest and reload": () => {
        if (photoIds.length > 0) person.remove([photoIds.at(-1)!]);
        this.leave(tab, true);
      },
      "add one and reload soon": () => {
        person.add(1);
        this.browser.later(person.page, this.random() * 1500, () => person.isLeaving || this.leave(tab, true));
      },
      "ask for the others": () => person.keeping.listOthers(),
    });
    // Mostly somebody stays in one tab and comes back to it. While the storage doesn't answer, they try something.
    const rare = ["leave", "the browser is killed", "delete one of the others", "another tab", "new", "remove all", "one of the others"];
    const names = Object.keys(actions);
    const often = person.isWaiting ? ["add a broken one", "layout"] : ["reload", "add", "remove the newest and reload", "add one and reload soon", "back", "add and back"];
    const name = this.pick([...names, ...[1, 2, 3].flatMap(() => names.filter((one) => !rare.includes(one))), ...[1, 2, 3, 4, 5, 6].flatMap(() => names.filter((one) => often.includes(one)))]);
    this.log.push(name);
    return actions[name]!() as void | Promise<void>;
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
      await world.act();
      world.noteShown();
      // Often at once, sometimes until everything is kept, and sometimes until a slow storage answers.
      const isPatient = world.isWaiting && world.random() < 0.5;
      const wait = isPatient ? 1 : world.random();
      await world.browser.pass(wait < 0.4 ? world.random() * 5 : wait < 0.7 ? world.random() * 600 : wait < 0.93 ? 3000 : 14_000);
      world.noteShown();
      world.lookForMixedUp();
      if (wait >= 0.93) world.lookForUnkept();
    }
    while (world.tabs.length > 0) world.leave(world.tabs[0]!, false);
    // A quiet visit in which everything can settle.
    world.open();
    await world.browser.pass(30_000);
    world.leave(world.tabs[0]!, false);
    await world.browser.pass(1000);
    world.look();
    world.lookForMixedUp();
    world.lookForLeftOut();
  } catch (error) {
    throw new Error(`Seed ${seed}: ${(error as Error).message}\n${world.log.join(", ")}`, { cause: error });
  }
  return world;
}

for (const [name, isWebKit] of [["WebKit", true], ["another browser", false]] as const)
  it(`no original is ever gone that the person didn't remove, in any order of things in ${name}`, async () => {
    const all = { opened: 0, startedEmpty: 0, startedWithout: 0, late: 0, notes: 0, takenOut: 0, stored: 0, stayed: 0 };
    for (let seed = 1; seed <= Number(process.env.SEEDS ?? 100); seed++) {
      const { seen } = await play(seed, isWebKit, 40);
      for (const key of Object.keys(all) as (keyof typeof all)[]) all[key] += seen[key];
    }
    if (process.env.SEEDS) console.log(name, all);
    // Otherwise nothing much was tried.
    expect(Math.min(all.opened, all.startedEmpty, all.startedWithout, all.late, all.stored)).toBeGreaterThan(20);
    if (isWebKit) expect(Math.min(all.notes, all.takenOut, all.stayed)).toBeGreaterThan(5);
  }, process.env.SEEDS ? 600_000 : undefined);

it("a file that can't be opened while the storage is slow doesn't cost the last collage (#911)", async () => {
  const world = new World(1, true);
  world.open(undefined, false);
  await world.browser.pass(1000);
  world.tabs[0]!.person.add(3);
  await world.browser.pass(5000);
  const { storage } = world.tabs[0]!;
  world.leave(world.tabs[0]!, false);
  await world.browser.pass(100);
  world.open(storage, true);
  await world.browser.pass(6400);
  expect(world.isWaiting).toBe(true);
  world.tabs[0]!.person.addBroken();
  await world.browser.pass(14_000);
  expect(world.tabs[0]!.person.choices.photoIds).toHaveLength(3);
  world.leave(world.tabs[0]!, false);
  world.open(storage, false);
  await world.browser.pass(5000);
  expect(world.tabs[0]!.person.choices.photoIds).toHaveLength(3);
  world.look();
});

/** A page with this many photos of an earlier visit, all stored. */
async function openedAgain(count: number): Promise<{ readonly world: World; readonly tab: World["tabs"][number]; readonly reloads: () => number }> {
  const world = new World(3, true);
  world.open(undefined, false);
  await world.browser.pass(1000);
  if (count > 0) world.tabs[0]!.person.add(count);
  await world.browser.pass(9000);
  world.leave(world.tabs[0]!, true); // So the photos are from an earlier visit.
  world.browser.answersAfter = () => 1;
  await world.browser.pass(5000);
  const tab = world.tabs[0]!;
  let reloads = 0;
  tab.person.page.onReload = () => void reloads++;
  return { world, tab, reloads: () => reloads };
}

it("after Back in WebKit, Undo still has a photo of an earlier visit (#1078)", async () => {
  const { world, tab: { person }, reloads } = await openedAgain(3);
  person.change({ photoIds: person.choices.photoIds.slice(1) });
  await world.browser.pass(5000);
  person.addLargeWithoutStep();
  await world.browser.pass(4000); // Its choices are stored, so no note is left.
  expect(person.wouldLose).toBe(true);
  await person.page.goAway(1);
  await world.browser.pass(500);
  person.page.comeBack();
  await world.browser.pass(9000);
  person.undo();
  await world.browser.pass(9000);
  expect([reloads(), person.choices.photoIds.length]).toEqual([0, 3]);
  for (const id of person.choices.photoIds) expect([...world.browser.stores.originals.keys()]).toContain(JSON.stringify([person.keeping.collageId, id]));
});

it("in WebKit, Back keeps new photos also when nothing is stored any more, as after a file that can't be opened (#1076)", async () => {
  const { world, tab: { person }, reloads } = await openedAgain(0);
  person.addBroken();
  await world.browser.pass(5000);
  person.addLargeWithoutStep();
  await person.page.goAway(1);
  await world.browser.pass(500);
  person.page.comeBack();
  await world.browser.pass(20_000);
  expect([reloads(), person.choices.photoIds.length]).toEqual([0, 1]);
  world.look();
});

it("in WebKit, Back twice while the storage is slow doesn't write over what another page stored (#1077)", async () => {
  const { world, tab, tab: { person }, reloads } = await openedAgain(3);
  person.add(1);
  await world.browser.pass(100);
  await person.page.goAway(0);
  await world.browser.pass(3500);
  world.tabs.splice(world.tabs.indexOf(tab), 1);
  world.open(undefined, false);
  const other = world.tabs[0]!.person;
  await world.browser.pass(6000);
  other.add(2);
  await world.browser.pass(9000);
  world.leave(world.tabs[0]!, false);
  await world.browser.pass(100);
  world.browser.answersAfter = () => 3000;
  person.page.comeBack();
  await world.browser.pass(500);
  await person.page.goAway(0);
  await world.browser.pass(2000);
  person.page.comeBack();
  await world.browser.pass(30_000);
  expect(reloads()).toBe(1);
  world.look();
});
