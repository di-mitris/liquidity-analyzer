'use client';

import React, { useState, useMemo, useCallback } from 'react';

interface Position {
  conditionId: string;
  title: string;
  slug: string;
  icon: string;
  outcome: string;
  curPrice: number;
  avgPrice: number;
  eventSlug: string;
  size: number;
  currentValue: number;
  initialValue: number;
  cashPnl: number;
  percentPnl: number;
  redeemable: boolean;
  mergeable: boolean;
  endDate: string | null;
}

interface EnrichedPosition extends Position {
  daysToResolution: number | null;
  manualEndDate?: string;
  capitalAtRisk: number;
  efficiency: number | null;
  compoundReturn: number | null;
  riskAdjustedScore: number | null;
}

interface Profile {
  name?: string;
  pseudonym?: string;
  profileImage?: string;
  proxyWallet?: string;
}

type SortField = 'title' | 'outcome' | 'curPrice' | 'size' | 'capitalAtRisk' | 'daysToResolution' | 'efficiency' | 'compoundReturn' | 'riskAdjustedScore';

function extractAddress(input: string): string | null {
  const trimmed = input.trim();
  if (/^0x[a-fA-F0-9]{40}$/i.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  const match = trimmed.match(/(0x[a-fA-F0-9]{40})/i);
  return match ? match[1].toLowerCase() : null;
}

function shortenAddress(addr: string): string {
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

function formatCurrency(val: number | undefined | null): string {
  if (val === undefined || val === null) return '-';
  return new Intl.NumberFormat('en-US', { 
    style: 'currency', 
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(val);
}

function formatPrice(val: number | undefined | null): string {
  if (val === undefined || val === null) return '-';
  return `${(val * 100).toFixed(1)}¢`;
}

function formatPercent(val: number | undefined | null): string {
  if (val === undefined || val === null || !isFinite(val)) return '-';
  return `${(val * 100).toFixed(2)}%`;
}

function formatNumber(val: number | undefined | null, decimals: number = 2): string {
  if (val === undefined || val === null || !isFinite(val)) return '-';
  return val.toFixed(decimals);
}

function calculateDaysToResolution(endDate: string | null | undefined): number | null {
  if (!endDate) return null;
  const end = new Date(endDate);
  const now = new Date();
  const diffMs = end.getTime() - now.getTime();
  const days = diffMs / (1000 * 60 * 60 * 24);
  return Math.max(0, days);
}

function calculateMetrics(price: number, days: number | null): {
  efficiency: number | null;
  compoundReturn: number | null;
  riskAdjustedScore: number | null;
} {
  if (days === null || days <= 0 || price <= 0 || price >= 1) {
    return { efficiency: null, compoundReturn: null, riskAdjustedScore: null };
  }

  // Efficiency = (100 - current_price) / days_to_resolution
  // Higher = more potential gain per day of waiting
  const priceInCents = price * 100;
  const efficiency = (100 - priceInCents) / days;

  // Compound = (100/price)^(1/days) - 1
  // This is the daily compound growth rate needed
  const compoundReturn = Math.pow(100 / priceInCents, 1 / days) - 1;

  // Risk_Adjusted_Score = Expected_Gain / (Volatility × √Days)
  // Expected gain per dollar = (1 - price) / price (potential profit / cost)
  // Volatility proxy = sqrt(price * (1 - price)) - highest at 50%
  const expectedGainPerDollar = (1 - price) / price;
  const volatility = Math.sqrt(price * (1 - price));
  const riskAdjustedScore = volatility > 0 ? expectedGainPerDollar / (volatility * Math.sqrt(days)) : null;

  return { efficiency, compoundReturn, riskAdjustedScore };
}

async function fetchPositions(address: string): Promise<Position[]> {
  const response = await fetch(`/api/positions?address=${address}`);
  if (!response.ok) throw new Error('Failed to fetch positions');
  return response.json();
}

async function fetchProfile(address: string): Promise<Profile | null> {
  const response = await fetch(`/api/profile?address=${address}`);
  if (!response.ok) return null;
  return response.json();
}

export default function PositionAnalyzer() {
  const [address, setAddress] = useState('');
  const [positions, setPositions] = useState<EnrichedPosition[]>([]);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [sortField, setSortField] = useState<SortField>('efficiency');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [manualDates, setManualDates] = useState<Record<string, string>>({});
  const [editingDate, setEditingDate] = useState<string | null>(null);

  const loadPositions = useCallback(async () => {
    const extracted = extractAddress(address);
    if (!extracted) {
      setError('Invalid wallet address');
      return;
    }

    setLoading(true);
    setError('');

    try {
      const [positionsData, profileData] = await Promise.all([
        fetchPositions(extracted),
        fetchProfile(extracted)
      ]);

      // Filter to open positions only
      const openPositions = positionsData.filter(p => !p.redeemable && !p.mergeable);

      // Enrich with calculated fields
      const enriched: EnrichedPosition[] = openPositions.map(p => {
        const effectiveEndDate = manualDates[p.conditionId] || p.endDate;
        const days = calculateDaysToResolution(effectiveEndDate);
        const metrics = calculateMetrics(p.curPrice, days);

        return {
          ...p,
          daysToResolution: days,
          manualEndDate: manualDates[p.conditionId],
          capitalAtRisk: p.currentValue || 0,
          ...metrics
        };
      });

      setPositions(enriched);
      setProfile(profileData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load positions');
    } finally {
      setLoading(false);
    }
  }, [address, manualDates]);

  const updateManualDate = useCallback((conditionId: string, date: string) => {
    setManualDates(prev => ({ ...prev, [conditionId]: date }));
    
    // Update position metrics with new date
    setPositions(prev => prev.map(p => {
      if (p.conditionId !== conditionId) return p;
      
      const effectiveEndDate = date || p.endDate;
      const days = calculateDaysToResolution(effectiveEndDate);
      const metrics = calculateMetrics(p.curPrice, days);

      return {
        ...p,
        daysToResolution: days,
        manualEndDate: date,
        ...metrics
      };
    }));
    
    setEditingDate(null);
  }, []);

  const sortedPositions = useMemo(() => {
    return [...positions].sort((a, b) => {
      let aVal: any = a[sortField];
      let bVal: any = b[sortField];

      // Handle nulls - push to bottom
      if (aVal === null && bVal === null) return 0;
      if (aVal === null) return 1;
      if (bVal === null) return -1;

      // String comparison for title
      if (sortField === 'title' || sortField === 'outcome') {
        return sortDir === 'asc' 
          ? String(aVal).localeCompare(String(bVal))
          : String(bVal).localeCompare(String(aVal));
      }

      // Numeric comparison
      return sortDir === 'asc' ? aVal - bVal : bVal - aVal;
    });
  }, [positions, sortField, sortDir]);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDir('desc');
    }
  };

  const SortIcon = ({ field }: { field: SortField }) => {
    if (sortField !== field) return <span style={{ opacity: 0.3, marginLeft: 4 }}>⇅</span>;
    return <span style={{ marginLeft: 4 }}>{sortDir === 'asc' ? '↑' : '↓'}</span>;
  };

  const totalCapitalAtRisk = positions.reduce((sum, p) => sum + p.capitalAtRisk, 0);
  const positionsWithDates = positions.filter(p => p.daysToResolution !== null).length;
  const positionsMissingDates = positions.length - positionsWithDates;

  return (
    <div style={{
      minHeight: '100vh',
      padding: '24px',
      maxWidth: '1800px',
      margin: '0 auto'
    }}>
      {/* Header */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
        marginBottom: '32px'
      }}>
        <div style={{ fontSize: '36px' }}>📊</div>
        <div>
          <h1 style={{
            margin: 0,
            fontSize: '28px',
            fontWeight: 700,
            background: 'linear-gradient(90deg, #22d3ee, #a78bfa)',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
            letterSpacing: '-0.5px'
          }}>
            POSITION ANALYZER
          </h1>
          <p style={{
            margin: '4px 0 0 0',
            fontSize: '13px',
            color: '#71717a',
            letterSpacing: '0.3px'
          }}>
            Liquidity metrics for Polymarket positions
          </p>
        </div>
      </div>

      {/* Input Section */}
      <div style={{
        background: 'rgba(255,255,255,0.03)',
        border: '1px solid rgba(255,255,255,0.08)',
        borderRadius: '16px',
        padding: '20px',
        marginBottom: '24px',
        display: 'flex',
        gap: '16px',
        alignItems: 'flex-end',
        flexWrap: 'wrap'
      }}>
        <div style={{ flex: 1, minWidth: '300px' }}>
          <label style={{
            display: 'block',
            fontSize: '11px',
            textTransform: 'uppercase',
            letterSpacing: '1.5px',
            color: '#a1a1aa',
            fontWeight: 600,
            marginBottom: '8px'
          }}>
            Wallet Address
          </label>
          <input
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadPositions()}
            placeholder="0x..."
            style={{
              width: '100%',
              padding: '12px 14px',
              background: 'rgba(0,0,0,0.4)',
              border: '1px solid rgba(255,255,255,0.1)',
              borderRadius: '10px',
              color: '#e4e4e7',
              fontSize: '14px',
              outline: 'none',
              fontFamily: "'JetBrains Mono', monospace",
              transition: 'border-color 0.2s'
            }}
          />
        </div>
        <button
          onClick={loadPositions}
          disabled={loading || !address}
          style={{
            padding: '12px 24px',
            background: loading ? 'rgba(34,211,238,0.3)' : 'linear-gradient(135deg, #22d3ee, #a78bfa)',
            border: 'none',
            borderRadius: '10px',
            color: '#0f0f1a',
            fontSize: '13px',
            fontWeight: 700,
            cursor: loading || !address ? 'not-allowed' : 'pointer',
            fontFamily: 'inherit',
            letterSpacing: '0.5px',
            textTransform: 'uppercase',
            opacity: loading || !address ? 0.6 : 1,
            whiteSpace: 'nowrap'
          }}
        >
          {loading ? '⏳ Loading...' : 'Analyze Positions'}
        </button>
      </div>

      {error && (
        <div style={{
          background: 'rgba(248,113,113,0.1)',
          border: '1px solid rgba(248,113,113,0.3)',
          borderRadius: '10px',
          padding: '12px 16px',
          marginBottom: '24px',
          color: '#f87171',
          fontSize: '14px'
        }}>
          {error}
        </div>
      )}

      {/* Profile & Stats Summary */}
      {positions.length > 0 && (
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: '16px',
          marginBottom: '24px'
        }}>
          {profile && (
            <div style={{
              background: 'rgba(255,255,255,0.03)',
              border: '1px solid rgba(255,255,255,0.08)',
              borderRadius: '12px',
              padding: '16px',
              display: 'flex',
              alignItems: 'center',
              gap: '12px'
            }}>
              {profile.profileImage && (
                <img
                  src={profile.profileImage}
                  alt=""
                  style={{ width: '48px', height: '48px', borderRadius: '50%', objectFit: 'cover' }}
                />
              )}
              <div>
                <div style={{ fontSize: '16px', fontWeight: 600, color: '#22d3ee' }}>
                  {profile.name || profile.pseudonym || 'Unknown'}
                </div>
                <div style={{ fontSize: '12px', color: '#71717a', fontFamily: "'JetBrains Mono', monospace" }}>
                  {shortenAddress(profile.proxyWallet || address)}
                </div>
              </div>
            </div>
          )}
          
          <div style={{
            background: 'rgba(255,255,255,0.03)',
            border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: '12px',
            padding: '16px'
          }}>
            <div style={{ fontSize: '11px', textTransform: 'uppercase', color: '#71717a', marginBottom: '4px' }}>
              Total Capital at Risk
            </div>
            <div style={{ fontSize: '24px', fontWeight: 700, color: '#fbbf24', fontFamily: "'JetBrains Mono', monospace" }}>
              {formatCurrency(totalCapitalAtRisk)}
            </div>
          </div>

          <div style={{
            background: 'rgba(255,255,255,0.03)',
            border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: '12px',
            padding: '16px'
          }}>
            <div style={{ fontSize: '11px', textTransform: 'uppercase', color: '#71717a', marginBottom: '4px' }}>
              Open Positions
            </div>
            <div style={{ fontSize: '24px', fontWeight: 700, color: '#e4e4e7' }}>
              {positions.length}
            </div>
          </div>

          <div style={{
            background: positionsMissingDates > 0 ? 'rgba(251,191,36,0.1)' : 'rgba(255,255,255,0.03)',
            border: `1px solid ${positionsMissingDates > 0 ? 'rgba(251,191,36,0.3)' : 'rgba(255,255,255,0.08)'}`,
            borderRadius: '12px',
            padding: '16px'
          }}>
            <div style={{ fontSize: '11px', textTransform: 'uppercase', color: '#71717a', marginBottom: '4px' }}>
              Missing Resolution Dates
            </div>
            <div style={{ fontSize: '24px', fontWeight: 700, color: positionsMissingDates > 0 ? '#fbbf24' : '#22c55e' }}>
              {positionsMissingDates}
            </div>
          </div>
        </div>
      )}

      {/* Metrics Legend */}
      {positions.length > 0 && (
        <div style={{
          background: 'rgba(255,255,255,0.03)',
          border: '1px solid rgba(255,255,255,0.08)',
          borderRadius: '12px',
          padding: '16px',
          marginBottom: '24px',
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
          gap: '16px',
          fontSize: '12px',
          color: '#a1a1aa'
        }}>
          <div>
            <span style={{ color: '#22d3ee', fontWeight: 600 }}>Efficiency</span> = (100 - price) / days
            <div style={{ color: '#71717a', marginTop: '2px' }}>Potential cents gained per day of waiting. Higher = faster exit value.</div>
          </div>
          <div>
            <span style={{ color: '#a78bfa', fontWeight: 600 }}>Compound</span> = (100/price)^(1/days) - 1
            <div style={{ color: '#71717a', marginTop: '2px' }}>Daily compound growth rate if resolved at $1. Higher = better daily return.</div>
          </div>
          <div>
            <span style={{ color: '#f472b6', fontWeight: 600 }}>Risk-Adjusted</span> = Gain / (Vol × √Days)
            <div style={{ color: '#71717a', marginTop: '2px' }}>Expected return normalized by volatility and time. Higher = better risk/reward.</div>
          </div>
        </div>
      )}

      {/* Positions Table */}
      {positions.length > 0 && (
        <div style={{
          background: 'rgba(255,255,255,0.03)',
          border: '1px solid rgba(255,255,255,0.08)',
          borderRadius: '16px',
          overflow: 'hidden'
        }}>
          <div style={{ overflow: 'auto' }}>
            <table style={{
              width: '100%',
              borderCollapse: 'collapse',
              fontSize: '13px'
            }}>
              <thead>
                <tr style={{ background: 'rgba(0,0,0,0.4)' }}>
                  <th onClick={() => handleSort('title')} style={thStyle}>
                    Market <SortIcon field="title" />
                  </th>
                  <th onClick={() => handleSort('outcome')} style={{ ...thStyle, textAlign: 'center', width: '70px' }}>
                    Side <SortIcon field="outcome" />
                  </th>
                  <th onClick={() => handleSort('curPrice')} style={{ ...thStyle, textAlign: 'right', width: '80px' }}>
                    Price <SortIcon field="curPrice" />
                  </th>
                  <th onClick={() => handleSort('size')} style={{ ...thStyle, textAlign: 'right', width: '100px' }}>
                    Shares <SortIcon field="size" />
                  </th>
                  <th onClick={() => handleSort('capitalAtRisk')} style={{ ...thStyle, textAlign: 'right', width: '110px' }}>
                    Capital <SortIcon field="capitalAtRisk" />
                  </th>
                  <th onClick={() => handleSort('daysToResolution')} style={{ ...thStyle, textAlign: 'right', width: '120px' }}>
                    Days Left <SortIcon field="daysToResolution" />
                  </th>
                  <th onClick={() => handleSort('efficiency')} style={{ ...thStyle, textAlign: 'right', width: '100px' }}>
                    Efficiency <SortIcon field="efficiency" />
                  </th>
                  <th onClick={() => handleSort('compoundReturn')} style={{ ...thStyle, textAlign: 'right', width: '100px' }}>
                    Compound <SortIcon field="compoundReturn" />
                  </th>
                  <th onClick={() => handleSort('riskAdjustedScore')} style={{ ...thStyle, textAlign: 'right', width: '100px' }}>
                    Risk-Adj <SortIcon field="riskAdjustedScore" />
                  </th>
                </tr>
              </thead>
              <tbody>
                {sortedPositions.map((pos, idx) => (
                  <tr 
                    key={`${pos.conditionId}-${pos.outcome}`}
                    style={{
                      borderBottom: '1px solid rgba(255,255,255,0.05)',
                      background: idx % 2 === 0 ? 'transparent' : 'rgba(255,255,255,0.02)'
                    }}
                  >
                    <td style={{ padding: '12px 16px', maxWidth: '350px' }}>
                      <a
                        href={`https://polymarket.com/event/${pos.eventSlug}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ color: '#e4e4e7', fontWeight: 500, lineHeight: 1.4 }}
                      >
                        {pos.title}
                      </a>
                    </td>
                    <td style={{ padding: '12px 16px', textAlign: 'center' }}>
                      <span style={{
                        padding: '4px 8px',
                        borderRadius: '6px',
                        fontSize: '11px',
                        fontWeight: 600,
                        background: pos.outcome === 'Yes' ? 'rgba(34,197,94,0.2)' : 'rgba(239,68,68,0.2)',
                        color: pos.outcome === 'Yes' ? '#22c55e' : '#ef4444'
                      }}>
                        {pos.outcome}
                      </span>
                    </td>
                    <td style={{ ...tdMono, textAlign: 'right', color: '#22d3ee' }}>
                      {formatPrice(pos.curPrice)}
                    </td>
                    <td style={{ ...tdMono, textAlign: 'right' }}>
                      {pos.size.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                    </td>
                    <td style={{ ...tdMono, textAlign: 'right', color: '#fbbf24' }}>
                      {formatCurrency(pos.capitalAtRisk)}
                    </td>
                    <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                      {editingDate === pos.conditionId ? (
                        <input
                          type="date"
                          autoFocus
                          defaultValue={pos.manualEndDate || (pos.endDate ? pos.endDate.split('T')[0] : '')}
                          onBlur={(e) => updateManualDate(pos.conditionId, e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') updateManualDate(pos.conditionId, e.currentTarget.value);
                            if (e.key === 'Escape') setEditingDate(null);
                          }}
                          style={{
                            background: 'rgba(0,0,0,0.5)',
                            border: '1px solid #22d3ee',
                            borderRadius: '6px',
                            color: '#e4e4e7',
                            padding: '4px 8px',
                            fontSize: '12px',
                            width: '130px'
                          }}
                        />
                      ) : (
                        <span
                          onClick={() => setEditingDate(pos.conditionId)}
                          style={{
                            cursor: 'pointer',
                            padding: '4px 8px',
                            borderRadius: '6px',
                            background: pos.daysToResolution === null ? 'rgba(251,191,36,0.2)' : 'transparent',
                            color: pos.daysToResolution === null ? '#fbbf24' : '#e4e4e7',
                            fontFamily: "'JetBrains Mono', monospace",
                            fontSize: '13px'
                          }}
                          title="Click to set resolution date"
                        >
                          {pos.daysToResolution !== null 
                            ? `${formatNumber(pos.daysToResolution, 1)}d`
                            : '⚠️ Set date'
                          }
                        </span>
                      )}
                    </td>
                    <td style={{ ...tdMono, textAlign: 'right', color: '#22d3ee' }}>
                      {formatNumber(pos.efficiency, 2)}
                    </td>
                    <td style={{ ...tdMono, textAlign: 'right', color: '#a78bfa' }}>
                      {formatPercent(pos.compoundReturn)}
                    </td>
                    <td style={{ ...tdMono, textAlign: 'right', color: '#f472b6' }}>
                      {formatNumber(pos.riskAdjustedScore, 3)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Empty State */}
      {!loading && positions.length === 0 && !error && (
        <div style={{
          background: 'rgba(255,255,255,0.03)',
          border: '1px solid rgba(255,255,255,0.08)',
          borderRadius: '16px',
          padding: '60px',
          textAlign: 'center',
          color: '#52525b'
        }}>
          <div style={{ fontSize: '56px', marginBottom: '16px', opacity: 0.5 }}>🔍</div>
          <p style={{ fontSize: '16px', marginBottom: '8px' }}>Enter a wallet address to analyze positions</p>
          <p style={{ fontSize: '13px' }}>View liquidity metrics and time-to-resolution for all open positions</p>
        </div>
      )}

      {/* Footer */}
      <div style={{
        marginTop: '32px',
        textAlign: 'center',
        fontSize: '12px',
        color: '#52525b'
      }}>
        Data from Polymarket API · Click "Days Left" to manually set resolution dates · 
        <a 
          href="https://polymarket.com" 
          target="_blank" 
          rel="noopener noreferrer"
          style={{ color: '#71717a', marginLeft: '4px' }}
        >
          polymarket.com
        </a>
      </div>
    </div>
  );
}

const thStyle: React.CSSProperties = {
  padding: '14px 16px',
  textAlign: 'left',
  fontWeight: 600,
  color: '#a1a1aa',
  fontSize: '11px',
  textTransform: 'uppercase',
  letterSpacing: '0.5px',
  cursor: 'pointer',
  userSelect: 'none',
  whiteSpace: 'nowrap',
  position: 'sticky',
  top: 0,
  background: 'rgba(0,0,0,0.8)'
};

const tdMono: React.CSSProperties = {
  padding: '12px 16px',
  fontFamily: "'JetBrains Mono', monospace",
  fontSize: '13px'
};
