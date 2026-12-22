import { createMpaPlugin, createPages } from "vite-plugin-virtual-mpa";
import { defineConfig, normalizePath } from "vite";
import path from "path";

const pages = createPages([
  {
    name: "botw",
    filename: "botw/index.html",
    entry: "/src/botw.ts",
    data: {
      title: "Breath of the Wild Interactive Map",
      description:
        "Interactive, searchable map of Hyrule with locations, descriptions, guides, and more.",
    },
  },
  {
    name: "la",
    filename: "la/index.html",
    entry: "/src/la.ts",
    data: {
      title: "Link's Awakening Interactive Map (Nintendo Switch)",
      description:
        "Interactive, searchable map of Koholint with locations, descriptions, guides, and more.",
    },
  },
  {
    name: "totk",
    filename: "totk/index.html",
    entry: "/src/totk.ts",
    data: {
      title: "Tears of the Kingdom Interactive Map",
      description:
        "Interactive, searchable map of Hyrule with locations, descriptions, guides, and more.",
    },
  },
  {
    name: "eow",
    filename: "eow/index.html",
    entry: "/src/eow.ts",
    data: {
      title: "Echoes of Wisdom Interactive Map",
      description:
        "Interactive, searchable map of Hyrule with locations, descriptions, guides, and more.",
    },
  },
  {
    name: "oot",
    filename: "oot/index.html",
    entry: "/src/oot.ts",
    data: {
      title: "Ocarina of Time Interactive Map",
      description:
        "Interactive, searchable map of Hyrule with locations, descriptions, guides, and more.",
    },
  },
  {
    name: "ss",
    filename: "ss/index.html",
    entry: "/src/ss.ts",
    data: {
      title: "Skyward Sword Interactive Map",
      description:
        "Interactive, searchable map of Hyrule with locations, descriptions, guides, and more.",
    },
  },
]);

// tslint:disable-next-line:no-default-export vite convention
export default defineConfig(({ command, mode, ssrBuild }) => ({
  // used to stop caches from serving marker data from an older build
  define: {
    "import.meta.env.BUILD_VERSION": JSON.stringify(Date.now().toString(36)),
  },
  base: mode === "production" ? "/maps/" : "/maps-beta/",
  plugins: [
    createMpaPlugin({
      template: "src/template.html",
      pages,
    }),
  ],
  resolve: {
    alias: {
      "@fonts": path.resolve(__dirname, "src", "fonts"),
    },
  },
}));
