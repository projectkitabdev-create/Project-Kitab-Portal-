import { rpc, useLoad } from '../lib/data';
import { monthName } from '../lib/kpis';
import { STAGES } from '../lib/places';
import { DataTable } from './Ui';
import { ErrorState } from './States';
import { SkeletonList } from './Skeleton';

type City = {
  place_id: string; name: string; state_name: string; stage_start: number | null; stage_end: number | null; paused: boolean;
  moves: number; sites_added: number; drives_held: number; volunteers: number;
};

const stage = (n: number | null) => (n === null ? 'New' : STAGES[n]);

/** The monthly city pipeline summary (expansions.md, Rhythm), for the management monthly report. */
export function CityPipeline({ period }: { period: string }) {
  const load = useLoad(() => rpc<City[]>('city_pipeline_summary', { p_period: period }), [period]);
  const cities = load.data ?? [];
  return (
    <section className="city-pipeline" aria-label="City pipeline">
      <h2>City pipeline, {monthName(period)}</h2>
      {load.error && !load.data ? <ErrorState message={load.error} onRetry={() => void load.reload()} />
        : load.loading && !load.data ? <SkeletonList label="Loading the city pipeline" />
        : (
          <DataTable caption={`City pipeline, ${monthName(period)}`} empty="No cities were on the register this month."
            headers={['City', 'State', 'Start of month', 'End of month', 'Stage moves', 'New sites', 'Drives held', 'Volunteers']}
            rows={cities.map((c) => [c.name, c.state_name, stage(c.stage_start), `${stage(c.stage_end)}${c.paused ? ', paused' : ''}`,
              c.moves, c.sites_added, c.drives_held, c.volunteers])} />
        )}
    </section>
  );
}
