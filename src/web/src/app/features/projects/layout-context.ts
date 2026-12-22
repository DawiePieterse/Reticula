import { Observable, catchError, firstValueFrom, of } from 'rxjs';
import { BuildingProps, FeatureCollection, GeoJsonLineString, GeoJsonPoint, LayoutApi, Network, RoadProps, StandProps } from './layout.api';
import { GeoJsonPolygon } from './geo';

/** The layout a network is drawn over. */
export interface LayoutContext {
  stands: FeatureCollection<StandProps> | null;
  buildings: FeatureCollection<BuildingProps, GeoJsonPolygon | GeoJsonPoint> | null;
  roads: FeatureCollection<RoadProps, GeoJsonLineString> | null;
  network: Network | null;
}

export const emptyContext = (): LayoutContext => ({ stands: null, buildings: null, roads: null, network: null });

/** Reads the layout for a background; a part that fails is left out, since the network on top is what matters. */
export async function loadContext(api: LayoutApi, id: string): Promise<LayoutContext> {
  const read = <T>(o: Observable<T>) => firstValueFrom(o.pipe(catchError(() => of(null))));
  const [stands, buildings, roads, network] = await Promise.all([read(api.stands(id)), read(api.buildings(id)), read(api.roads(id)), read(api.network(id))]);
  return { stands, buildings, roads, network };
}
