'use client';

import { useEffect, useMemo, useRef } from 'react';
import { MapContainer, TileLayer, useMap, AttributionControl } from 'react-leaflet';
import L, { type LeafletEventHandlerFnMap } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import { TILE_ATTRIBUTION, TILE_URL } from './tiles';
import type { CoffeeShop } from '@/lib/types/coffee';

// Loaded only via next/dynamic(..., { ssr: false }) from app/map — Leaflet
// touches `window`/`document` at import time, so it can never be part of a
// server-rendered bundle.

const DEFAULT_CENTER: [number, number] = [55.7558, 37.6173]; // Moscow — a
// reasonable fallback only shown for the instant before FitAllBounds below
// re-centers on the shops that actually have coordinates.
const DEFAULT_ZOOM = 4;
const FALLBACK_PIN_COLOR = '#8A7A6C';

export interface FlyTarget {
  center: [number, number];
  zoom: number;
}

function pinIconFor(color: string | undefined): L.DivIcon {
  return L.divIcon({
    className: '',
    html: `<div style="
      width:26px;height:26px;border-radius:50% 50% 50% 0;
      background:${color || FALLBACK_PIN_COLOR};transform:rotate(-45deg);
      border:2px solid var(--color-surface, #ffffff);
      box-shadow:0 1px 4px rgba(0,0,0,.35);
    "></div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 26],
    popupAnchor: [0, -20],
  });
}

// <MapContainer>'s center/zoom props are only read once, on mount — react-
// leaflet does not react to them changing (see its own docs). Re-centering
// after that needs the imperative map instance, which only exists inside
// the map's own React tree, hence this child component reading useMap().
function FlyTo({ target }: { target: FlyTarget | null }) {
  const map = useMap();
  useEffect(() => {
    if (target) map.flyTo(target.center, target.zoom, { duration: 0.75 });
  }, [target, map]);
  return null;
}

// Fits every visible pin into view exactly once, right after the shop list
// first resolves — not on every re-render, or it would fight the city
// filter's own FlyTo the moment a guest picks a city.
function FitAllBounds({ shops }: { shops: CoffeeShop[] }) {
  const map = useMap();
  const fitted = useRef(false);
  useEffect(() => {
    if (fitted.current || shops.length === 0) return;
    fitted.current = true;
    const bounds = L.latLngBounds(
      shops.map((shop) => [shop.lat as number, shop.lng as number] as [number, number])
    );
    map.fitBounds(bounds, { padding: [48, 48], maxZoom: 12 });
  }, [shops, map]);
  return null;
}

// Императивный слой кластеров поверх useMap() вместо react-leaflet-cluster:
// обёртка MarkerClusterGroup из react-leaflet-cluster@2 вызывает useEffect внутри
// фабрики createElement, которую @react-leaflet/core дергает только на первом
// рендере. При повторном рендере (открытие/закрытие карточки кофейни, догрузка
// coffee_shops из Supabase) порядок хуков съезжает, список эффектов React
// повреждается, и при размонтировании карта падает в ErrorBoundary
// («Cannot read properties of undefined (reading 'destroy')»).
function ShopMarkers({
  shops,
  icons,
  handlersById,
}: {
  shops: CoffeeShop[];
  icons: Map<string, L.DivIcon>;
  handlersById: Map<string, LeafletEventHandlerFnMap>;
}) {
  const map = useMap();

  useEffect(() => {
    // animate:false глушит spiderfy/zoom DOM-анимации leaflet.markercluster.
    const clusterGroup = L.markerClusterGroup({
      chunkedLoading: true,
      showCoverageOnHover: false,
      animate: false,
    });
    const markers = shops.map((shop) => {
      const marker = L.marker([shop.lat as number, shop.lng as number], {
        icon: icons.get(shop.id),
        title: shop.name,
        alt: shop.name,
      });
      const handlers = handlersById.get(shop.id);
      if (handlers) marker.on(handlers);
      return marker;
    });
    clusterGroup.addLayers(markers);
    map.addLayer(clusterGroup);

    return () => {
      map.removeLayer(clusterGroup);
      clusterGroup.clearLayers();
    };
  }, [map, shops, icons, handlersById]);

  return null;
}

export function CafeMapClient({
  shops,
  flyTarget,
  onSelectShop,
}: {
  shops: CoffeeShop[]; // pre-filtered to shops with lat/lng both set and numeric
  flyTarget: FlyTarget | null;
  onSelectShop: (shop: CoffeeShop) => void;
}) {
  const icons = useMemo(
    () => new Map(shops.map((shop) => [shop.id, pinIconFor(shop.brandColor)])),
    [shops]
  );

  // One stable handlers object per shop, keyed by id and recomputed only
  // when the shop list itself changes — not a fresh `{ click: ... }`
  // literal on every render. react-leaflet's eventHandlers prop is compared
  // by reference: a new literal every render makes it unbind and rebind the
  // marker's click listener on every re-render (including the one the click
  // itself triggers), which is wasted churn at best and, combined with
  // leaflet.markercluster's own DOM housekeeping on click, a real crash
  // vector at worst.
  const handlersById = useMemo(() => {
    const map = new Map<string, LeafletEventHandlerFnMap>();
    for (const shop of shops) {
      map.set(shop.id, { click: () => onSelectShop(shop) });
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onSelectShop is the page's setState, stable across renders
  }, [shops]);

  return (
    <MapContainer
      center={DEFAULT_CENTER}
      zoom={DEFAULT_ZOOM}
      className="w-full h-full"
      scrollWheelZoom
      // Leaflet's default attribution control adds a "Leaflet" flag link —
      // replaced below by one with prefix={false}: only the OSM credit the
      // tile usage policy requires.
      attributionControl={false}
    >
      <AttributionControl position="bottomright" prefix={false} />
      <TileLayer attribution={TILE_ATTRIBUTION} url={TILE_URL} />
      <FitAllBounds shops={shops} />
      <FlyTo target={flyTarget} />
      <ShopMarkers shops={shops} icons={icons} handlersById={handlersById} />
    </MapContainer>
  );
}
