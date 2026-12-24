import { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { DollarSign, Ticket, Calendar, TrendingUp, Wallet, Users } from 'lucide-react';
import { Skeleton } from '../../components/ui/skeleton';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../../components/ui/button';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

const OrganizerDashboard = () => {
  const { getAuthHeaders } = useAuth();
  const [stats, setStats] = useState(null);
  const [chartData, setChartData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [chartPeriod, setChartPeriod] = useState(7);

  const fetchStats = useCallback(async () => {
    try {
      const response = await axios.get(`${API}/organizer/stats`, {
        headers: getAuthHeaders()
      });
      setStats(response.data);
    } catch (error) {
      console.error('Failed to fetch stats:', error);
    } finally {
      setLoading(false);
    }
  }, [getAuthHeaders]);

  const fetchChartData = useCallback(async () => {
    try {
      const response = await axios.get(`${API}/organizer/sales-chart?days=${chartPeriod}`, {
        headers: getAuthHeaders()
      });
      setChartData(response.data);
    } catch (error) {
      console.error('Failed to fetch chart data:', error);
    }
  }, [chartPeriod, getAuthHeaders]);

  useEffect(() => {
    fetchStats();
    const interval = setInterval(fetchStats, 30000);
    return () => clearInterval(interval);
  }, [fetchStats]);

  useEffect(() => {
    fetchChartData();
  }, [fetchChartData]);

  const formatPrice = (price) => {
    return new Intl.NumberFormat('fr-DJ').format(price) + ' DJF';
  };

  const formatShortPrice = (price) => {
    if (price >= 1000000) return (price / 1000000).toFixed(1) + 'M';
    if (price >= 1000) return (price / 1000).toFixed(0) + 'K';
    return price.toString();
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array(4).fill(0).map((_, i) => (
            <Skeleton key={i} className="h-32 rounded-2xl" />
          ))}
        </div>
        <Skeleton className="h-80 rounded-2xl" />
      </div>
    );
  }

  if (!stats) return null;

  const ticketsRemaining = stats.total_tickets_available - stats.total_tickets_sold;

  const statCards = [
    {
      title: 'Billets vendus',
      value: stats.total_tickets_sold,
      subtitle: `sur ${stats.total_tickets_available} disponibles`,
      icon: Ticket,
      color: 'text-primary',
      bgColor: 'bg-accent',
    },
    {
      title: 'Chiffre d\'affaires',
      value: formatPrice(stats.total_revenue),
      subtitle: 'Total généré',
      icon: DollarSign,
      color: 'text-success',
      bgColor: 'bg-accent',
    },
    {
      title: 'Billets restants',
      value: ticketsRemaining,
      subtitle: 'À vendre',
      icon: Calendar,
      color: 'text-primary',
      bgColor: 'bg-accent',
    },
    {
      title: 'Net estimé',
      value: formatPrice(stats.net_revenue),
      subtitle: `Après commission de ${stats.commission_rate} %`,
      icon: Wallet,
      color: 'text-warning',
      bgColor: 'bg-warning/10',
    },
  ];

  const maxRevenue = chartData ? Math.max(...chartData.data.map(d => d.revenue), 1) : 1;

  return (
    <div className="space-y-8">
      {/* Header */}
      <div>
        <h1 className="font-display font-bold text-2xl md:text-3xl text-foreground mb-2">
          Vue d'ensemble
        </h1>
        <p className="text-muted-foreground">Vos ventes en temps réel</p>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {statCards.map((stat, index) => (
          <div key={index} className="panel p-5 rounded-xl" data-testid={`stat-card-${index}`}>
            <div className="flex items-center justify-between mb-3">
              <div className={`w-11 h-11 rounded-xl ${stat.bgColor} flex items-center justify-center`}>
                <stat.icon className={stat.color} size={22} />
              </div>
            </div>
            <p className="text-muted-foreground text-sm mb-1">{stat.title}</p>
            <p className="font-mono font-bold text-xl text-foreground">{stat.value}</p>
            <p className="text-muted-foreground text-xs mt-1">{stat.subtitle}</p>
          </div>
        ))}
      </div>

      {/* Sales Chart */}
      <div className="panel p-6 rounded-xl">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h3 className="font-display font-semibold text-lg text-foreground">
              Ventes par jour
            </h3>
            <p className="text-muted-foreground text-sm">Évolution sur les {chartPeriod} derniers jours</p>
          </div>
          <div className="flex gap-2">
            <Button
              variant={chartPeriod === 7 ? "default" : "outline"}
              size="sm"
              onClick={() => setChartPeriod(7)}
              className={chartPeriod === 7 ? "bg-primary text-primary-foreground" : ""}
            >
              7 jours
            </Button>
            <Button
              variant={chartPeriod === 30 ? "default" : "outline"}
              size="sm"
              onClick={() => setChartPeriod(30)}
              className={chartPeriod === 30 ? "bg-primary text-primary-foreground" : ""}
            >
              30 jours
            </Button>
          </div>
        </div>

        {chartData && chartData.data.length > 0 ? (
          <div className="relative">
            {/* Chart Container */}
            <div className="h-[220px] border-b border-l border-border pl-12 pb-8 relative">
              {/* Y-axis labels */}
              <div className="absolute left-0 top-0 bottom-8 flex flex-col justify-between text-xs text-muted-foreground">
                <span>{formatShortPrice(maxRevenue)}</span>
                <span>{formatShortPrice(maxRevenue / 2)}</span>
                <span>0</span>
              </div>

              {/* SVG Chart */}
              <svg 
                className="absolute left-12 top-0 right-0 bottom-8" 
                viewBox="0 0 800 180"
                preserveAspectRatio="none"
              >
                {/* Gradient definitions */}
                <defs>
                  <linearGradient id="lineGradient" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#D4AF37" />
                    <stop offset="100%" stopColor="#F4D03F" />
                  </linearGradient>
                  <linearGradient id="areaGradient" x1="0%" y1="0%" x2="0%" y2="100%">
                    <stop offset="0%" stopColor="#D4AF37" stopOpacity="0.3" />
                    <stop offset="100%" stopColor="#D4AF37" stopOpacity="0" />
                  </linearGradient>
                </defs>

                {/* Area fill */}
                <path
                  d={`M 0 180 ${chartData.data.map((d, i) => {
                    const x = chartData.data.length === 1 ? 400 : (i / (chartData.data.length - 1)) * 800;
                    const y = 180 - (d.revenue / maxRevenue) * 160;
                    return `L ${x} ${y}`;
                  }).join(' ')} L 800 180 Z`}
                  fill="url(#areaGradient)"
                />

                {/* Line */}
                <path
                  d={chartData.data.map((d, i) => {
                    const x = chartData.data.length === 1 ? 400 : (i / (chartData.data.length - 1)) * 800;
                    const y = 180 - (d.revenue / maxRevenue) * 160;
                    return `${i === 0 ? 'M' : 'L'} ${x} ${y}`;
                  }).join(' ')}
                  fill="none"
                  stroke="url(#lineGradient)"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />

                {/* Data points */}
                {chartData.data.map((d, i) => {
                  const x = chartData.data.length === 1 ? 400 : (i / (chartData.data.length - 1)) * 800;
                  const y = 180 - (d.revenue / maxRevenue) * 160;
                  return (
                    <g key={i}>
                      <circle
                        cx={x}
                        cy={y}
                        r="6"
                        fill="#171719"
                        stroke="#D4AF37"
                        strokeWidth="2"
                        vectorEffect="non-scaling-stroke"
                      />
                      <title>{`${d.date}: ${formatPrice(d.revenue)} (${d.tickets} billets)`}</title>
                    </g>
                  );
                })}
              </svg>

              {/* X-axis labels */}
              <div className="absolute bottom-0 left-12 right-0 flex justify-between text-xs text-muted-foreground transform translate-y-6">
                {chartData.data.filter((_, i) => {
                  const step = chartPeriod === 7 ? 1 : Math.ceil(chartData.data.length / 6);
                  return i % step === 0 || i === chartData.data.length - 1;
                }).map((d, i) => (
                  <span key={i}>{d.date.slice(5)}</span>
                ))}
              </div>
            </div>

            {/* Chart Legend */}
            <div className="flex items-center justify-center gap-6 mt-8 text-sm">
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 rounded-full bg-success"></div>
                <span className="text-muted-foreground">Revenus</span>
              </div>
              <div className="flex items-center gap-2">
                <Users size={14} className="text-primary" />
                <span className="text-muted-foreground">
                  {chartData.data.reduce((sum, d) => sum + d.tickets, 0)} billets cette période
                </span>
              </div>
            </div>
          </div>
        ) : (
          <div className="h-[200px] flex items-center justify-center text-muted-foreground">
            Aucune donnée de ventes pour cette période
          </div>
        )}
      </div>

      {/* Events Progress */}
      <div className="panel p-6 rounded-xl">
        <h3 className="font-display font-semibold text-lg text-foreground mb-6">
          Progression des Ventes par Événement
        </h3>
        <div className="space-y-4">
          {stats.events?.length > 0 ? (
            stats.events.map((event) => (
              <div key={event.id} className="p-4 rounded-xl bg-muted">
                <div className="flex items-center justify-between mb-2">
                  <div>
                    <p className="text-foreground font-medium">{event.title}</p>
                    <p className="text-muted-foreground text-sm">{event.date}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono font-bold text-success">{formatPrice(event.revenue)}</p>
                    <p className="text-muted-foreground text-sm">{event.sold} / {event.total} vendus</p>
                  </div>
                </div>
                <div className="w-full bg-muted rounded-full h-3">
                  <div 
                    className="bg-primary h-3 rounded-full transition-all duration-500"
                    style={{ width: `${event.percentage}%` }}
                  />
                </div>
                <p className="text-right text-xs text-muted-foreground mt-1">{event.percentage}%</p>
              </div>
            ))
          ) : (
            <div className="text-center py-8 text-muted-foreground">
              Aucun événement. Créez votre premier événement!
            </div>
          )}
        </div>
      </div>

      {/* Promo Codes Stats */}
      {stats.promo_codes?.length > 0 && (
        <div className="panel p-6 rounded-xl">
          <h3 className="font-display font-semibold text-lg text-foreground mb-6">
            Performance des Codes Promo
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="text-left text-muted-foreground text-sm">
                  <th className="pb-3">Code</th>
                  <th className="pb-3">Utilisations</th>
                  <th className="pb-3">Ventes Générées</th>
                </tr>
              </thead>
              <tbody className="text-foreground">
                {stats.promo_codes.map((promo, index) => (
                  <tr key={index} className="border-t border-border">
                    <td className="py-3 font-mono text-success">{promo.code}</td>
                    <td className="py-3">{promo.uses} / {promo.max_uses}</td>
                    <td className="py-3 font-mono">{formatPrice(promo.total_sales)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

export default OrganizerDashboard;
