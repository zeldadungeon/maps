import "./common/style.scss";
import * as Schema from "./common/JSONSchema";
import { Layer } from "./common/Layer";
import { MarkerEditorHandler } from "./common/Handlers/MarkerEditorHandler";
import tileInfo from "./oot-tiles.json";
import { ZDMap } from "./common/ZDMap";

// Coordinates run from -4096 to 4096 no matter how large the map image is, so
// a sharper version of the same image can be dropped in without moving markers.
const MAP_SIZE_COORDS = 8192;

// Markers with one of these tags only exist in that era; players can show or
// hide each in Settings. Markers with neither are in both.
const ERAS = ["Child Only", "Adult Only"];

window.onload = async () => {
  const map = ZDMap.create({
    directory: "oot",
    gameTitle: "Ocarina of Time",
    mapSizePixels: tileInfo.mapSizePixels, // written by tools/make-tiles.mjs
    mapSizeCoords: MAP_SIZE_COORDS,
    tileSizePixels: tileInfo.tileSizePixels,
    tileVersion: tileInfo.version,
    center: [0, -340], // middle of Hyrule; the dungeon panels make the image wider on the right
    zoom: 2,
  });
  const mapLayer = map.addMapLayer();

  // Marker editor is available in "npm run dev" and on staging, never in prod
  const editor =
    import.meta.env.MODE === "production"
      ? undefined
      : new MarkerEditorHandler(map, "oot", ERAS);
  map.addControls([...ERAS], [], editor ? [editor] : []);

  try {
    const response = await fetch(
      `${import.meta.env.BASE_URL}oot/markers/pins.json?v=${
        import.meta.env.BUILD_VERSION
      }`,
      { cache: "no-cache" }
    );
    let categories: Schema.Category[] = await response.json();
    if (editor) {
      categories = editor.load(categories);
    }

    // Filter list is built from pins.json; categories without an icon are text labels
    map.addLegend(
      categories.flatMap((c) => {
        const icon = c.layers[0]?.icon;
        return icon
          ? [
              {
                name: c.name,
                iconUrl: `${import.meta.env.BASE_URL}oot/icons/${icon.url}`,
                iconWidth: icon.width,
                iconHeight: icon.height,
              },
            ]
          : [];
      })
    );
    for (const category of categories) {
      mapLayer.addCategory(
        category.name,
        category.layers.map((l) =>
          Layer.fromJSON(
            l,
            category.name,
            category.link,
            category.source,
            "oot",
            map.wiki
          )
        )
      );
    }
  } catch (ex) {
    console.log(ex);
    map.showNotification("Markers were unable to load.");
  }

  await map.initializeWikiConnector().catch((ex) => console.log(ex));
};
