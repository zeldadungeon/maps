import * as ZDCRS from "./ZDCRS";
import { LatLngBounds, Map, Marker, Point } from "leaflet";
import {
  ObjectsControl,
  Options as ObjectsControlOptions,
} from "./Controls/ObjectsControl";
import { ControlDock } from "./Controls/ControlDock";
import { dom } from "@fortawesome/fontawesome-svg-core";
import { Dialog } from "./Dialog";
import { FilterControl } from "./Controls/FilterControl";
import { ICategory } from "./ICategory";
import { LayersControl } from "./Controls/LayersControl";
import { LocalStorage } from "./LocalStorage";
import { MapLayer } from "./MapLayer";
import { params } from "./QueryParameters";
import { SearchControl } from "./Controls/SearchControl";
import { SettingsControl } from "./Controls/SettingsControl";
import { ToastControl } from "./ToastControl";
import { WikiConnector } from "./WikiConnector";
import { ZDMarker } from "./ZDMarker";
import { ZoomControl } from "./Controls/ZoomControl";
import { ZDHandler } from "./Handlers/ZDHandler";

dom.watch();

export interface ZDMapOptions extends L.MapOptions {
  directory: string;
  gameTitle: string;
  mapSizePixels: number;
  mapSizeCoords?: number;
  tileSizePixels: number;
  /** Changes whenever the tiles do, so that caches don't serve old ones */
  tileVersion?: string;
}

/**
 * Base class for all Zelda maps
 */
export class ZDMap extends Map {
  // BUGBUG refactor to avoid having to suppress null checking
  public wiki!: WikiConnector;
  public tileVersion?: string;
  private layers = <MapLayer[]>[];
  private filterControl?: FilterControl;
  private settingsControl?: SettingsControl;
  private layersControl?: LayersControl;
  private toastControl = new ToastControl();

  private constructor(
    element: string | HTMLElement,
    public directory: string,
    private tileSize: number,
    private bounds: LatLngBounds,
    options?: L.MapOptions
  ) {
    super(element, options);
  }

  public static create(options: ZDMapOptions): ZDMap {
    const maxZoom = Math.round(
      Math.log(options.mapSizePixels / options.tileSizePixels) * Math.LOG2E
    );
    if (options.maxZoom == undefined) {
      options.maxZoom = maxZoom;
    }
    if (options.zoom == undefined) {
      options.zoom = maxZoom - 2;
    }

    const initZoom = Number(params.z);
    if (!isNaN(Number(params.z))) {
      options.zoom = initZoom;
    }
    let initLat = Number(params.x);
    if (isNaN(initLat)) {
      initLat = Number(params.lat);
    }
    let initLng = Number(params.y);
    if (isNaN(initLng)) {
      initLng = Number(params.lng);
    }
    if (!isNaN(initLat) && !isNaN(initLng)) {
      options.center = [initLat, initLng];
    }

    const crs = ZDCRS.create(
      options.mapSizeCoords ?? options.mapSizePixels,
      options.tileSizePixels
    );
    options.crs = crs;

    const bounds = new LatLngBounds(
      crs.pointToLatLng(new Point(0, options.mapSizePixels), maxZoom),
      crs.pointToLatLng(new Point(options.mapSizePixels, 0), maxZoom)
    );
    options.maxBounds = bounds.pad(0.5);

    options.zoomControl = false; // using a custom zoom control instead
    options.attributionControl = false;

    const map = new ZDMap(
      "map",
      options.directory,
      options.tileSizePixels,
      bounds,
      options
    );
    map.tileVersion = options.tileVersion;
    map.getContainer().classList.add(`zd-map-${options.directory}`);

    const dialog = new Dialog(map);
    map.wiki = new WikiConnector(
      options.directory,
      options.gameTitle,
      dialog.showDialog.bind(dialog),
      map.toastControl.showNotification.bind(map.toastControl)
    );

    if (params.p === "on" && options.center) {
      const pin = new Marker(options.center).addTo(map);
      pin.on("click", () => map.removeLayer(pin));
      map.updateUrlPinClosed();
    }

    map.on("moveend", function () {
      map.updateUrl();
    });

    map.on("zoomend", function () {
      map.layers.forEach((l) => l.updateZoom(map.getZoom()));
      map.updateUrl();
    });

    map.on("click", (e) => {
      console.log(e.latlng);
      map.panTo(e.latlng);
    });

    return map;
  }

  public addMapLayer(
    layerName = "Default",
    tilePath: string | undefined = undefined,
    layerIdEnabled?: string,
    selected = true
  ): MapLayer {
    const layer = new MapLayer(
      this,
      layerName,
      tilePath,
      layerIdEnabled,
      this.tileSize,
      this.getMaxZoom(),
      this.bounds
    );
    layer.updateZoom(this.getZoom());
    this.addLayer(layer);
    this.layers.push(layer);
    if (selected) {
      layer.show();
    }

    return layer;
  }

  public addControls(
    tags: string[] = [],
    objectCategories: ObjectsControlOptions[] = [],
    handlers: ZDHandler[] = []
  ): void {
    const settingsStore = LocalStorage.getStore(this.directory, "settings");
    const controls = new ControlDock(settingsStore);
    controls.addTo(this);

    // Search
    controls.addControl(
      new SearchControl(this.layers, (m, l) => this.focusOn(m, l))
    );

    // Filter
    this.filterControl = new FilterControl(this.layers, settingsStore);
    controls.addControl(this.filterControl, true);

    // Objects
    if (objectCategories.length > 0) {
      for (const cat of objectCategories) {
        cat.icon = `${import.meta.env.BASE_URL}${this.directory}/icons/${
          cat.icon
        }.png`;
        controls.addControl(
          new ObjectsControl(cat, settingsStore, (selectedObjects) =>
            this.layers.forEach((l) => l.updateSelectedObjects(selectedObjects))
          )
        );
      }
    }

    // Settings
    tags.push("Completed");
    this.settingsControl = new SettingsControl(
      this.wiki,
      settingsStore,
      this.layers,
      tags,
      handlers,
      controls
    );
    controls.addControl(this.settingsControl);

    // Layers
    if (this.layers.length > 1) {
      this.layersControl = new LayersControl({
        layers: this.layers,
      });
      if (params.l != undefined) {
        this.layersControl.selectLayer(params.l);
      }
      this.layersControl.onLayerSelected((layer) =>
        this.updateUrlLayer(layer.layerName)
      );
      controls.addLayers(this.layersControl);
    }

    // Zoom
    const zoomControl = new ZoomControl({
      minZoom: this.getMinZoom(),
      maxZoom: this.getMaxZoom(),
      initialZoom: this.getZoom(),
      zoomIn: () => this.zoomIn(),
      zoomOut: () => this.zoomOut(),
    });
    controls.addZoom(zoomControl);
    this.on("zoomend zoomlevelschange", (_) => {
      zoomControl.setZoom(this.getZoom());
    });

    this.toastControl.addTo(this);

    const now = Date.now();
    if (now < Date.parse("2023-07-22T11:00Z")) {
      this.toastControl.showStickyNotification(
        now < Date.parse("2023-07-15T17:00Z")
          ? "Tune in to the Zelda Dungeon Marathon charity stream event starting July 15th"
          : "Tune in to the Zelda Dungeon Marathon charity stream event happening now!",
        "https://www.zeldadungeon.net/marathon"
      );
    }
  }

  public addLegend(categories: ICategory[] = [], group?: string): void {
    for (const category of categories) {
      this.filterControl?.addCategory(category, group);
    }
  }

  public async initializeWikiConnector(): Promise<void> {
    await this.wiki.getLoggedInUser();
    if (this.settingsControl && this.wiki.user) {
      this.settingsControl.login(this.wiki.user.name);
    }

    // load marker completion from wiki into marker layers
    const completedMarkers = await this.wiki.getCompletedMarkers();
    for (let i = 0; i < completedMarkers.length; ++i) {
      for (const layer of this.layers) {
        const marker = layer.getMarkerById(completedMarkers[i]);
        if (marker) {
          marker.complete();
          break;
        }
      }
    }
  }

  // TODO move this whole function to MapLayer
  public addMarker(marker: ZDMarker, layer: MapLayer): void {
    marker.on("internallinkclicked", (event) => {
      console.log(event);
      this.navigateToMarkerById(<string>(<any>event).linkTarget);
    });
    if (
      params.m === marker.id ||
      params.id === marker.id ||
      params.m?.replace(/[_+]/g, " ") === marker.id ||
      params.id?.replace(/[_+]/g, " ") === marker.id
    ) {
      this.focusOn(marker, layer);
    }
    marker.handleZoom(this.getZoom());
  }

  public navigateToMarkerById(id: string): void {
    // TODO get (or set?) active layer
    for (const layer of this.layers) {
      const marker = layer.getMarkerById(id);
      if (marker) {
        this.focusOn(marker, layer);
        break;
      }
    }
  }

  public showNotification(message: string): void {
    this.toastControl.showNotification(message);
  }

  private focusOn(marker: ZDMarker, layer: MapLayer): void {
    this.filterControl?.reset();
    this.layersControl?.selectLayer(layer.layerName);
    this.setView(
      marker.getLatLng(),
      Math.max(marker.getMinZoom(), this.getZoom())
    );
    layer.openPopupWhenLoaded(marker);
  }

  private updateUrlLayer(layerName: string) {
    const url = new URL(window.location.toString());
    url.searchParams.set("l", layerName);
    url.searchParams.delete("m");
    url.searchParams.delete("id");
    history.pushState({}, "", url);
  }

  private updateUrl() {
    const url = new URL(window.location.toString());
    const zoom = this.getZoom();
    const center = this.getCenter();
    url.searchParams.set("z", `${zoom}`);
    url.searchParams.set("x", `${Math.floor(center.lat)}`);
    url.searchParams.set("y", `${Math.floor(center.lng)}`);
    url.searchParams.delete("m");
    url.searchParams.delete("id");
    history.pushState({}, "", url);
  }

  private updateUrlPinClosed() {
    const url = new URL(window.location.toString());
    url.searchParams.delete("p");
    history.pushState({}, "", url);
  }
}
