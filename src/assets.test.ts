import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Images, tested with the real database code (test/memoryDb.ts) and a pretend
// file system (test/fakeFs.ts). Making thumbnails needs browser image tools
// (createImageBitmap, <canvas>) that Node does not have; small stand-ins
// below pretend to be an image of a given size.
vi.mock("@tauri-apps/plugin-sql", () => import("./test/memoryDb"));
vi.mock("@tauri-apps/plugin-fs", () => import("./test/fakeFs"));
vi.mock("@tauri-apps/api/path", () => import("./test/fakeFs"));
vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: (path: string) => `asset://localhost${path}`,
}));

import { firstThumbs, removeAssetsForNote, resolveImages, saveImage } from "./assets";
import { getDb } from "./db";
import { bytes, files, resetFs, textOf } from "./test/fakeFs";
import { resetDb, rows } from "./test/memoryDb";

/* ---- Stand-ins for the browser's image tools ---- */

let imageSize = { width: 1600, height: 800 };
let thumbType: string | null = "image/webp"; // null: the browser cannot make a thumbnail
let canvas = { width: 0, height: 0 };

function stubImageTools() {
  vi.stubGlobal("createImageBitmap", async () => ({ ...imageSize, close: () => {} }));
  vi.stubGlobal("document", {
    createElement: () => {
      canvas = {
        width: 0,
        height: 0,
        getContext: () => ({ drawImage: () => {} }),
        toBlob: (done: (b: Blob | null) => void) =>
          done(thumbType ? new Blob([bytes("thumbnail")], { type: thumbType }) : null),
      } as unknown as typeof canvas;
      return canvas;
    },
  });
}

const png = (content = "picture") => new File([bytes(content)], "photo.png", { type: "image/png" });

async function sha256(text: string) {
  const d = await crypto.subtle.digest("SHA-256", bytes(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Registers an image in the database directly (without saveImage).
async function asset(id: string, noteId: string, hash: string, thumb: string | null = `thumbs/${hash}.webp`) {
  const db = await getDb();
  await db.execute(
    "INSERT INTO assets (id, node_id, path, thumb_path, mime, hash) VALUES ($1, $2, $3, $4, 'image/png', $5)",
    [id, noteId, `originals/${hash}.png`, thumb, hash]
  );
}

beforeEach(async () => {
  imageSize = { width: 1600, height: 800 };
  thumbType = "image/webp";
  stubImageTools();
  resetFs();
  await getDb();
  resetDb();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("saving an image", () => {
  it("stores the original and a thumbnail, named by the image's fingerprint", async () => {
    const hash = await sha256("picture");

    const saved = await saveImage("note1", png());

    expect(textOf(`/data/assets/originals/${hash}.png`)).toBe("picture");
    expect(textOf(`/data/assets/thumbs/${hash}.webp`)).toBe("thumbnail");
    expect(saved.src).toBe(`asset://localhost/data/assets/originals/${hash}.png`);
    expect(rows("SELECT id, node_id, path, thumb_path, mime, width, height, hash FROM assets")).toEqual([
      {
        id: saved.id,
        node_id: "note1",
        path: `originals/${hash}.png`,
        thumb_path: `thumbs/${hash}.webp`,
        mime: "image/png",
        width: 1600,
        height: 800,
        hash,
      },
    ]);
  });

  it("makes the thumbnail at most 320 pixels on its longest side", async () => {
    imageSize = { width: 1600, height: 800 };
    await saveImage("n", png("wide"));
    expect([canvas.width, canvas.height]).toEqual([320, 160]);

    imageSize = { width: 900, height: 3000 };
    await saveImage("n", png("tall"));
    expect([canvas.width, canvas.height]).toEqual([96, 320]);
  });

  it("does not enlarge small images, and never makes a 0-pixel thumbnail", async () => {
    imageSize = { width: 100, height: 50 };
    await saveImage("n", png("small"));
    expect([canvas.width, canvas.height]).toEqual([100, 50]);

    imageSize = { width: 4000, height: 1 };
    await saveImage("n", png("thin line"));
    expect([canvas.width, canvas.height]).toEqual([320, 1]);
  });

  it("stores the same picture only once, even when two notes use it", async () => {
    const writes: string[] = [];
    const set = files.set.bind(files);
    vi.spyOn(files, "set").mockImplementation((path, data) => {
      writes.push(path);
      return set(path, data);
    });

    await saveImage("note1", png("same"));
    await saveImage("note2", png("same"));

    expect(writes.filter((p) => p.includes("/originals/"))).toHaveLength(1);
    expect(writes.filter((p) => p.includes("/thumbs/"))).toHaveLength(1);
    expect(rows("SELECT node_id FROM assets ORDER BY node_id")).toEqual([
      { node_id: "note1" },
      { node_id: "note2" },
    ]);
  });

  it("accepts PNG, JPEG, GIF and WebP with the right file ending", async () => {
    for (const [type, ending] of [
      ["image/jpeg", "jpg"],
      ["image/gif", "gif"],
      ["image/webp", "webp"],
    ]) {
      await saveImage("n", new File([bytes(type)], "x", { type }));
      const hash = await sha256(type);
      expect(files.has(`/data/assets/originals/${hash}.${ending}`)).toBe(true);
    }
  });

  it("refuses other file types (for example HEIC) and stores nothing", async () => {
    const heic = new File([bytes("heic")], "IMG_0001.HEIC", { type: "image/heic" });
    await expect(saveImage("n", heic)).rejects.toThrow("Unsupported image type: image/heic");
    const unknown = new File([bytes("?")], "file", { type: "" });
    await expect(saveImage("n", unknown)).rejects.toThrow("Unsupported image type: unknown");
    expect(files.size).toBe(0);
    expect(rows("SELECT * FROM assets")).toEqual([]);
  });

  it("saves the thumbnail as PNG when the browser cannot make WebP", async () => {
    thumbType = "image/png";
    const hash = await sha256("picture");
    await saveImage("n", png());
    expect(files.has(`/data/assets/thumbs/${hash}.png`)).toBe(true);
  });

  it("stops with an error when no thumbnail can be made", async () => {
    thumbType = null;
    await expect(saveImage("n", png())).rejects.toThrow("Could not create thumbnail");
    expect(rows("SELECT * FROM assets")).toEqual([]);
  });
});

describe("showing images in a note", () => {
  const doc = (...content: object[]) => JSON.stringify({ type: "doc", content });
  const img = (assetId: string, src = "old-address") => ({ type: "image", attrs: { assetId, src } });

  it("rebuilds each image's address from the app folder", async () => {
    await asset("a1", "n", "h1");
    const out = JSON.parse(await resolveImages(doc(img("a1"))));
    expect(out.content[0].attrs.src).toBe("asset://localhost/data/assets/originals/h1.png");
  });

  it("also finds images inside lists and quotes", async () => {
    await asset("a1", "n", "h1");
    const nested = doc({
      type: "bulletList",
      content: [{ type: "listItem", content: [img("a1")] }],
    });
    const out = JSON.parse(await resolveImages(nested));
    expect(out.content[0].content[0].content[0].attrs.src).toBe(
      "asset://localhost/data/assets/originals/h1.png"
    );
  });

  it("leaves an image unchanged when its file is unknown", async () => {
    const out = JSON.parse(await resolveImages(doc(img("missing"))));
    expect(out.content[0].attrs.src).toBe("old-address");
  });

  it("returns notes without images, or unreadable content, exactly as they were", async () => {
    const plain = doc({ type: "paragraph", content: [{ type: "text", text: "Hi" }] });
    expect(await resolveImages(plain)).toBe(plain);
    expect(await resolveImages("{not json")).toBe("{not json");
  });
});

describe("thumbnails on canvas cards", () => {
  it("picks each note's first image that has a thumbnail", async () => {
    await asset("a1", "noteA", "first");
    await asset("a2", "noteA", "second");
    await asset("b1", "noteB", "nothumb", null);
    await asset("b2", "noteB", "withthumb");
    expect(await firstThumbs()).toEqual({
      noteA: "asset://localhost/data/assets/thumbs/first.webp",
      noteB: "asset://localhost/data/assets/thumbs/withthumb.webp",
    });
  });
});

describe("removing a note's images (Delete forever)", () => {
  const put = (hash: string) => {
    files.set(`/data/assets/originals/${hash}.png`, bytes("PNG"));
    files.set(`/data/assets/thumbs/${hash}.webp`, bytes("WEBP"));
  };
  const onDisk = (hash: string) =>
    files.has(`/data/assets/originals/${hash}.png`) && files.has(`/data/assets/thumbs/${hash}.webp`);

  it("removes the note's own images from the disk and the database", async () => {
    await asset("a1", "noteA", "own");
    put("own");
    await removeAssetsForNote("noteA");
    expect(rows("SELECT * FROM assets")).toEqual([]);
    expect(files.size).toBe(0);
  });

  it("keeps a picture that another note still uses", async () => {
    await asset("a1", "noteA", "shared");
    await asset("b1", "noteB", "shared");
    put("shared");

    await removeAssetsForNote("noteA");

    expect(onDisk("shared")).toBe(true);
    expect(rows("SELECT node_id FROM assets")).toEqual([{ node_id: "noteB" }]);

    await removeAssetsForNote("noteB"); // the last user is gone: now the files go
    expect(onDisk("shared")).toBe(false);
  });

  it("does not touch other notes' images", async () => {
    await asset("a1", "noteA", "mine");
    await asset("b1", "noteB", "yours");
    put("mine");
    put("yours");
    await removeAssetsForNote("noteA");
    expect(onDisk("yours")).toBe(true);
  });

  it("copes with files that are already gone", async () => {
    await asset("a1", "noteA", "vanished");
    await asset("a2", "noteA", "nothumb", null);
    await expect(removeAssetsForNote("noteA")).resolves.toBeUndefined();
    expect(rows("SELECT * FROM assets")).toEqual([]);
  });
});
