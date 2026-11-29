import { Node } from "@tiptap/core";

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

// Returns a clean http(s) address, or null if the text isn't a single web address.
export function normalizeUrl(raw: string, requireScheme = false): string | null {
  const t = raw.trim();
  if (!t || /\s/.test(t)) return null;
  let candidate: string | null = null;
  if (/^https?:\/\//i.test(t)) candidate = t;
  else if (!requireScheme && /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(t)) {
    candidate = `https://${t}`;
  }
  if (!candidate) return null;
  try {
    const u = new URL(candidate);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export const LinkCard = Node.create({
  name: "linkCard",
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return { url: { default: "" }, title: { default: "" } };
  },

  parseHTML() {
    return [
      {
        tag: "a[data-link-card]",
        getAttrs: (el) => {
          const a = el as HTMLElement;
          return {
            url: a.getAttribute("href") ?? "",
            title: a.getAttribute("data-title") ?? "",
          };
        },
      },
    ];
  },

  renderHTML({ node }) {
    const url = node.attrs.url as string;
    const title = node.attrs.title as string;
    return [
      "a",
      {
        href: url,
        "data-link-card": "",
        "data-title": title,
        class: "link-card",
      },
      ["span", { class: "lc-title" }, title || hostOf(url)],
      ["span", { class: "lc-url" }, url],
    ];
  },

  renderText({ node }) {
    return node.attrs.url as string;
  },
});
