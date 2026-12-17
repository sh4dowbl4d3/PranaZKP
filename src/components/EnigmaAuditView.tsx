import { useMemo, useState } from 'react';
import { ArrowRight, Search } from 'lucide-react';
import { ENIGMA_60_PROBLEMS, ENIGMA_TRACKS } from '../data/enigmaAuditData';

interface EnigmaAuditViewProps {
  onOpenPrototype: () => void;
}

export function EnigmaAuditView({ onOpenPrototype }: EnigmaAuditViewProps) {
  const [search, setSearch] = useState('');
  const [trackFilter, setTrackFilter] = useState<string>('all');
  const [gapFilter, setGapFilter] = useState<'All' | 'Unbuilt' | 'Partial' | 'Solved'>('All');
  const [softwareOnly, setSoftwareOnly] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ENIGMA_60_PROBLEMS.filter((item) => {
      if (trackFilter !== 'all' && item.trackId !== trackFilter) return false;
      if (gapFilter !== 'All' && item.gapStatus !== gapFilter) return false;
      if (softwareOnly && !item.pureSoftwareFeasible) return false;
      if (!q) return true;
      return (
        item.id.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        item.existingSolutions.toLowerCase().includes(q) ||
        item.primaryDomain.toLowerCase().includes(q)
      );
    }).sort((a, b) => b.noveltyScore - a.noveltyScore);
  }, [search, trackFilter, gapFilter, softwareOnly]);

  const counts = useMemo(() => {
    const pureSoftware = ENIGMA_60_PROBLEMS.filter((p) => p.pureSoftwareFeasible).length;
    const unbuilt = ENIGMA_60_PROBLEMS.filter((p) => p.gapStatus === 'Unbuilt').length;
    const partial = ENIGMA_60_PROBLEMS.filter((p) => p.gapStatus === 'Partial').length;
    return { total: ENIGMA_60_PROBLEMS.length, pureSoftware, unbuilt, partial };
  }, []);

  return (
    <div className="space-y-6">
      {/* Summary Header Banner */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-3xl">
            <p className="text-xs font-medium text-[#0F4C81]">
              ENIGMA 2.0 National Hackathon · Complete 60-Challenge Research Matrix
            </p>
            <h2 className="mt-1 text-lg font-semibold text-slate-900">
              Why EN2-58 (ABDM Zero-Knowledge Health Locker) Ranked #1 Unbuilt Software Challenge
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
              Across all 60 problems in 9 Sustainable Development domains, {counts.pureSoftware} are
              pure-software feasible without custom IoT/hardware. Existing tools already cover major
              parts of climate twins, energy profilers (EcoLogits/CodeCarbon), Panchayat portals
              (eGramSwaraj/Bhugram), and fleet brake telemetry (COMPREDICT/Damoov). EN2-58 remains
              unbuilt in production across India's ABDM stack.
            </p>
          </div>

          <button
            type="button"
            onClick={onOpenPrototype}
            className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 self-start rounded-lg bg-[#0F4C81] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#0c3e69] transition-colors"
          >
            Open EN2-58 Prototype
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-4 border-t border-slate-100 pt-4 sm:grid-cols-4">
          <div>
            <div className="text-xs text-slate-500">Total PDF Challenges</div>
            <div className="mt-0.5 font-mono text-xl font-semibold text-slate-900 tabular-nums">
              {counts.total}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Pure Software Feasible</div>
            <div className="mt-0.5 font-mono text-xl font-semibold text-slate-900 tabular-nums">
              {counts.pureSoftware}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Partially Solved</div>
            <div className="mt-0.5 font-mono text-xl font-semibold text-amber-700 tabular-nums">
              {counts.partial}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Unbuilt in Production</div>
            <div className="mt-0.5 font-mono text-xl font-semibold text-emerald-700 tabular-nums">
              {counts.unbuilt} (EN2-58)
            </div>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ID, title, or existing tool..."
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F4C81] focus:outline-none"
            />
          </div>

          <select
            value={trackFilter}
            onChange={(e) => setTrackFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-[#0F4C81] focus:outline-none"
          >
            <option value="all">All 9 Tracks</option>
            {Object.entries(ENIGMA_TRACKS).map(([id, name]) => (
              <option key={id} value={id}>
                {id}. {name}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(['All', 'Unbuilt', 'Partial', 'Solved'] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setGapFilter(status)}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  gapFilter === status
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {status}
              </button>
            ))}
          </div>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
          <input
            type="checkbox"
            checked={softwareOnly}
            onChange={(e) => setSoftwareOnly(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-[#0F4C81] focus:ring-[#0F4C81]"
          />
          Pure Software & Public APIs Only
        </label>
      </div>

      {/* 60-Problem Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="py-2.5 pl-5 pr-3">ID</th>
                <th className="px-3 py-2.5">Problem Statement & Domain</th>
                <th className="px-3 py-2.5">Software / Hardware</th>
                <th className="px-3 py-2.5">Existing Solutions Found</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="py-2.5 pl-3 pr-5 text-right">Gap Index</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filtered.map((p) => (
                <tr
                  key={p.id}
                  className={p.selectedWinner ? 'bg-[#0F4C81]/[0.04]' : 'hover:bg-slate-50'}
                >
                  <td className="py-3 pl-5 pr-3 font-mono font-semibold text-slate-900 whitespace-nowrap">
                    {p.id}
                  </td>
                  <td className="px-3 py-3 max-w-sm">
                    <div className="font-semibold text-slate-900">
                      {p.title}
                      {p.selectedWinner && (
                        <span className="ml-2 font-mono text-[11px] font-semibold text-[#0F4C81]">
                          (Selected Prototype)
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-slate-500">
                      Track {p.trackId} · {p.primaryDomain}
                    </div>
                  </td>
                  <td className="px-3 py-3 text-slate-600">
                    <div className="font-medium text-slate-800">
                      {p.pureSoftwareFeasible ? 'Pure Software' : 'Hardware Required'}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">{p.hardwareDependency}</div>
                  </td>
                  <td className="px-3 py-3 max-w-md text-slate-600 leading-relaxed">
                    {p.existingSolutions}
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap font-semibold">
                    <span
                      className={
                        p.gapStatus === 'Unbuilt'
                          ? 'text-emerald-700'
                          : p.gapStatus === 'Partial'
                            ? 'text-amber-700'
                            : 'text-slate-500'
                      }
                    >
                      {p.gapStatus}
                    </span>
                  </td>
                  <td className="py-3 pl-3 pr-5 text-right font-mono font-semibold text-slate-900 tabular-nums">
                    {p.noveltyScore}/100
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
