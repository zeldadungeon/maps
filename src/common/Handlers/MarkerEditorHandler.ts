import * as Schema from "../JSONSchema";
import {
  Control,
  DivIcon,
  DomEvent,
  DomUtil,
  LatLng,
  LayerGroup,
  LeafletMouseEvent,
  Marker,
  PopupEvent,
} from "leaflet";
import { LocalStorage } from "../LocalStorage";
import { ZDHandler } from "./ZDHandler";
import { ZDMap } from "../ZDMap";

interface Draft {
  /** pins.json as it was when the draft was started */
  base: string;
  categories: Schema.Category[];
}

/**
 * Lets staff add, edit, move and delete markers on the map, then download the
 * updated pins.json. Edits are kept in this browser until downloaded and published.
 */
export class MarkerEditorHandler extends ZDHandler {
  name = "Marker Editor";
  private categories: Schema.Category[] = [];
  private published = "[]";
  private store: LocalStorage;
  private enabled = false;
  private panel = new Control({ position: "topright" });
  private labelHandles = new LayerGroup();
  private pin?: Marker;

  /**
   * @param eras Tags for markers that only exist in one version of the map.
   * A marker can have at most one. Markers without one are in every version.
   */
  constructor(
    private map: ZDMap,
    directory: string,
    private eras: string[] = []
  ) {
    super();
    this.store = LocalStorage.getStore(directory, "editor");
    this.panel.onAdd = () => this.createPanel();
  }

  /** Returns the categories to display: the unpublished draft if there is one. */
  load(published: Schema.Category[]): Schema.Category[] {
    this.published = JSON.stringify(published);
    const draft = this.store.getItem<Draft | undefined>("draft");
    if (draft && JSON.stringify(draft.categories) !== this.published) {
      this.categories = draft.categories;
      if (draft.base !== this.published) {
        this.map.showNotification(
          "pins.json has changed since you started editing. Downloading your version would overwrite those changes."
        );
      }
    } else {
      this.store.clear();
      this.categories = JSON.parse(this.published);
    }
    if (this.enabled) {
      this.refresh();
    }

    return this.categories;
  }

  addHooks(): void {
    this.enabled = true;
    this.map.on("click", this.onMapClick, this);
    this.map.on("popupopen", this.onPopupOpen, this);
    this.panel.addTo(this.map);
    this.labelHandles.addTo(this.map);
    this.refresh();
  }

  removeHooks(): void {
    this.enabled = false;
    this.map.off("click", this.onMapClick, this);
    this.map.off("popupopen", this.onPopupOpen, this);
    this.closeForm();
    this.panel.remove();
    this.labelHandles.remove();
  }

  private refresh(): void {
    this.panel.remove();
    this.panel.addTo(this.map);

    // text labels aren't clickable, so give each a handle to edit it with
    this.labelHandles.clearLayers();
    for (const category of this.categories) {
      for (const layer of category.layers.filter((l) => !l.icon)) {
        for (const marker of layer.markers) {
          new Marker(marker.coords, {
            zIndexOffset: 1000, // above the label's own (invisible) icon
            icon: new DivIcon({
              className: "zd-editor-label-handle",
              iconSize: [12, 12],
              iconAnchor: [6, 26], // just above the text
            }),
          })
            .bindTooltip(`Edit label: ${marker.name}`)
            .on("click", () => this.openForm(marker.coords, marker.id))
            .addTo(this.labelHandles);
        }
      }
    }
  }

  private createPanel(): HTMLElement {
    const panel = DomUtil.create("div", "zd-editor");
    DomEvent.disableClickPropagation(panel);
    const hasDraft = this.store.getItem("draft") != undefined;
    DomUtil.create("p", "", panel).innerText = hasDraft
      ? "You have unpublished marker changes, saved in this browser only."
      : "Click the map to add a marker, or a marker to edit it.";
    if (hasDraft) {
      this.addButton(panel, "Download pins.json", () => this.download());
      this.addButton(panel, "Discard changes", () => {
        if (confirm("Discard all of your unpublished marker changes?")) {
          this.store.clear();
          location.reload();
        }
      });
    }

    return panel;
  }

  private onMapClick(e: LeafletMouseEvent): void {
    this.openForm(e.latlng);
  }

  private onPopupOpen(e: PopupEvent): void {
    const id = (<{ myOptions?: { id: string } }>(<unknown>e.popup)).myOptions
      ?.id;
    const content = e.popup.getContent();
    if (
      id == undefined ||
      !(content instanceof HTMLElement) ||
      content.querySelector(".zd-editor-edit")
    ) {
      return;
    }
    const button = this.addButton(content, "Edit marker", () => {
      const marker = this.find(id)?.marker;
      if (marker) {
        this.map.closePopup();
        this.openForm(marker.coords, id);
      }
    });
    DomUtil.addClass(button, "zd-editor-edit");
    e.popup.update();
  }

  private find(id: string) {
    for (const category of this.categories) {
      for (const layer of category.layers) {
        const marker = layer.markers.find((m) => m.id === id);
        if (marker) {
          return { category, layer, marker };
        }
      }
    }
    return undefined;
  }

  private openForm(coords: LatLng | L.LatLngTuple, id?: string): void {
    this.closeForm();
    const existing = id == undefined ? undefined : this.find(id);

    const form = DomUtil.create("form", "zd-editor-form");
    const category = this.addField(form, "Category", "select");
    for (const c of this.categories) {
      const option = DomUtil.create("option", "", category);
      option.value = option.innerText = c.name;
    }
    category.value =
      existing?.category.name ??
      this.store.getItem<string | undefined>("lastCategory") ??
      this.categories.find((c) => c.layers[0]?.icon)?.name ??
      "";
    const name = this.addField(form, "Name", "input");
    name.required = true;
    name.value = existing?.marker.name ?? "";
    const era = this.eras.length
      ? this.addField(form, "Era", "select")
      : undefined;
    if (era) {
      for (const [value, text] of [
        ["", "Both"],
        ...this.eras.map((e) => [e, e]),
      ]) {
        const option = DomUtil.create("option", "", era);
        option.value = value;
        option.innerText = text;
      }
      era.value =
        existing?.marker.tags?.find((t) => this.eras.includes(t)) ?? "";
    }
    const link = this.addField(form, "Wiki article title", "input");
    link.value = existing?.marker.link ?? "";
    const image = this.addField(form, "Picture (file name or URL)", "input");
    image.value = existing?.marker.image ?? "";
    const description = this.addField(form, "Description", "textarea");
    description.rows = 3;
    description.placeholder = "Leave blank to use the wiki article's summary";
    description.value = existing?.marker.description ?? "";

    DomUtil.create("p", "", form).innerText = "Drag the pin to adjust it.";
    DomUtil.create("button", "", form).innerText = "Save";
    this.addButton(form, "Cancel", () => this.closeForm());
    if (existing) {
      this.addButton(form, "Delete", () => {
        if (confirm(`Delete "${existing.marker.name}"?`)) {
          this.removeMarker(existing);
          this.save();
        }
      });
    }

    const pin = new Marker(coords, {
      draggable: true,
      zIndexOffset: 1000,
      icon: new DivIcon({
        className: "",
        html: '<svg width="24" height="36" viewBox="0 0 24 36"><path d="M12 35C10 26 1 20 1 12a11 11 0 0 1 22 0c0 8-9 14-11 23z" fill="#e8413c" stroke="#fff" stroke-width="2"/><circle cx="12" cy="12" r="4" fill="#fff"/></svg>',
        iconSize: [24, 36],
        iconAnchor: [12, 36],
        popupAnchor: [0, -36],
      }),
    });
    this.pin = pin;
    pin.bindPopup(form, {
      autoClose: false,
      closeOnClick: false,
      minWidth: 240,
    });
    pin.on("dragend", () => pin.openPopup());
    pin.addTo(this.map).openPopup();

    DomEvent.on(form, "submit", (e) => {
      DomEvent.stop(e);
      const target = this.categories.find((c) => c.name === category.value);
      if (!target || !name.value.trim()) {
        return;
      }
      const latlng = pin.getLatLng();
      const tags = (existing?.marker.tags ?? []).filter(
        (t) => !this.eras.includes(t)
      );
      if (era?.value) {
        tags.push(era.value);
      }
      const marker: Schema.Marker = {
        ...existing?.marker, // keep fields this form doesn't edit
        coords: [Math.round(latlng.lat), Math.round(latlng.lng)],
        id: existing?.marker.id ?? this.createId(target.name),
        name: name.value.trim(),
        link: link.value.trim(),
        image: image.value.trim() || undefined,
        description: description.value.trim() || undefined,
        tags: tags.length ? tags : undefined,
      };
      if (existing && existing.category === target) {
        const { markers } = existing.layer;
        markers[markers.indexOf(existing.marker)] = marker;
      } else {
        if (existing) {
          this.removeMarker(existing);
        }
        target.layers[0].markers.push(marker);
      }
      this.store.setItem("lastCategory", target.name);
      this.save();
    });
  }

  private closeForm(): void {
    this.pin?.remove();
    this.pin = undefined;
  }

  private addField<K extends "input" | "select" | "textarea">(
    form: HTMLElement,
    label: string,
    tag: K
  ): HTMLElementTagNameMap[K] {
    const container = DomUtil.create("label", "", form);
    DomUtil.create("span", "", container).innerText = label;
    return DomUtil.create(tag, "", container);
  }

  private addButton(
    parent: HTMLElement,
    text: string,
    onClick: () => void
  ): HTMLButtonElement {
    const button = DomUtil.create("button", "", parent);
    button.type = "button";
    button.innerText = text;
    DomEvent.on(button, "click", onClick);
    return button;
  }

  private removeMarker(found: {
    layer: Schema.Layer;
    marker: Schema.Marker;
  }): void {
    found.layer.markers = found.layer.markers.filter((m) => m !== found.marker);
  }

  // Completion data is stored by marker id, so ids must never change once published
  private createId(categoryName: string): string {
    const prefix = categoryName.replace(/[^A-Za-z0-9]/g, "");
    let n = 1;
    while (this.find(`${prefix}${n.toString().padStart(3, "0")}`)) {
      ++n;
    }
    return `${prefix}${n.toString().padStart(3, "0")}`;
  }

  private save(): void {
    const draft = this.store.getItem<Draft | undefined>("draft");
    this.store.setItem<Draft>("draft", {
      base: draft?.base ?? this.published,
      categories: this.categories,
    });
    // simplest reliable way to redraw; map position is kept in the URL
    location.reload();
  }

  private download(): void {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(this.categories, null, 2) + "\n"], {
        type: "application/json",
      })
    );
    link.download = "pins.json";
    link.click();
    URL.revokeObjectURL(link.href);
  }
}
