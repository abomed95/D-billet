import { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { 
  Activity, Users, Ticket, Clock, AlertTriangle, 
  RefreshCw, ArrowLeft, TrendingUp, User, Shield,
  CheckCircle, XCircle, Zap, BarChart3
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Progress } from '../../components/ui/progress';
import { useAuth } from '../../context/AuthContext';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

const OrganizerLiveDashboard = () => {
  const { eventId } = useParams();
  const navigate = useNavigate();
  const { getAuthHeaders } = useAuth();
  
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [lastRefresh, setLastRefresh] = useState(null);
  const [autoRefresh, setAutoRefresh] = useState(true);

  const fetchDashboard = useCallback(async () => {
    try {
      const response = await axios.get(
        `${API}/organizer/events/${eventId}/live-dashboard`,
        { headers: getAuthHeaders() }
      );
      setData(response.data);
      setLastRefresh(new Date());
      setError(null);
    } catch (err) {
      console.error('Dashboard fetch error:', err);
      setError(err.response?.data?.detail || 'Erreur de chargement');
    } finally {
      setLoading(false);
    }
  }, [eventId, getAuthHeaders]);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(fetchDashboard, 5000); // Refresh every 5s
    return () => clearInterval(interval);
  }, [autoRefresh, fetchDashboard]);

  const formatTime = (isoString) => {
    return new Date(isoString).toLocaleTimeString('fr-FR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center">
          <Activity className="text-success mx-auto mb-4 animate-pulse" size={48} />
          <p className="text-muted-foreground">Chargement du tableau de bord...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="text-center">
          <XCircle className="text-destructive mx-auto mb-4" size={48} />
          <p className="text-destructive mb-4">{error}</p>
          <Button onClick={() => navigate('/organizer')} variant="outline">
            <ArrowLeft size={18} className="mr-2" />
            Retour
          </Button>
        </div>
      </div>
    );
  }

  const maxHourlyEntries = Math.max(...data.hourly_entries.map(h => h.entries), 1);

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <div className="bg-navy p-4">
        <div className="max-w-7xl mx-auto">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <Button aria-label="Retour"
                variant="ghost"
                size="sm"
                onClick={() => navigate('/organizer')}
                className="text-white hover:bg-white/10 hover:text-white"
              >
                <ArrowLeft size={20} />
              </Button>
              <div>
                <h1 className="font-display font-bold text-xl text-white flex items-center gap-2">
                  <Activity className="animate-pulse" size={24} />
                  Suivi en direct
                </h1>
                <p className="text-white text-sm">{data.event.title}</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-right text-white text-xs hidden sm:block">
                <p>Dernière MAJ</p>
                <p className="text-white">{lastRefresh?.toLocaleTimeString('fr-FR')}</p>
              </div>
              <Button aria-label="Actualiser"
                variant={autoRefresh ? "default" : "outline"}
                size="sm"
                onClick={() => setAutoRefresh(!autoRefresh)}
                className={autoRefresh ? "bg-white/15 text-white" : "border-white/30 bg-transparent text-white"}
              >
                <RefreshCw size={16} className={autoRefresh ? "animate-spin" : ""} />
              </Button>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto p-4 space-y-6">
        {/* Main Stats */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Entries */}
          <div className="panel p-5 rounded-2xl relative overflow-hidden">
            <div className="relative">
              <div className="flex items-center justify-between mb-2">
                <Users className="text-success" size={24} />
                <span className="text-success text-xs font-medium animate-pulse">LIVE</span>
              </div>
              <p className="text-4xl font-bold text-foreground">{data.stats.entries}</p>
              <p className="text-muted-foreground text-sm">Entrées</p>
            </div>
          </div>
          
          {/* Remaining */}
          <div className="panel p-5 rounded-2xl relative overflow-hidden">
            <div className="relative">
              <Ticket className="text-primary mb-2" size={24} />
              <p className="text-4xl font-bold text-foreground">{data.stats.remaining}</p>
              <p className="text-muted-foreground text-sm">Restants</p>
            </div>
          </div>
          
          {/* Entry Rate */}
          <div className="panel p-5 rounded-2xl relative overflow-hidden">
            <div className="relative">
              <TrendingUp className="text-primary mb-2" size={24} />
              <p className="text-4xl font-bold text-foreground">{data.stats.entry_rate_percent}%</p>
              <p className="text-muted-foreground text-sm">Taux d'entrée</p>
            </div>
          </div>
          
          {/* Entry Speed */}
          <div className="panel p-5 rounded-2xl relative overflow-hidden">
            <div className="relative">
              <Zap className="text-warning mb-2" size={24} />
              <p className="text-4xl font-bold text-foreground">{data.stats.entry_rate_per_min}</p>
              <p className="text-muted-foreground text-sm">Entrées/min</p>
            </div>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="panel p-5 rounded-2xl">
          <div className="flex items-center justify-between mb-3">
            <span className="text-muted-foreground">Progression des entrées</span>
            <span className="text-foreground font-medium">
              {data.stats.entries} / {data.stats.total_tickets}
            </span>
          </div>
          <Progress 
            value={data.stats.entry_rate_percent} 
            className="h-4 bg-muted"
          />
        </div>

        <div className="grid lg:grid-cols-2 gap-6">
          {/* Hourly Chart */}
          <div className="panel p-5 rounded-2xl">
            <div className="flex items-center gap-2 mb-4">
              <BarChart3 className="text-primary" size={20} />
              <h3 className="font-semibold text-foreground">Affluence par heure</h3>
            </div>
            <div className="flex items-end gap-2 h-40">
              {data.hourly_entries.map((hour, idx) => (
                <div key={idx} className="flex-1 flex flex-col items-center">
                  <div 
                    className="w-full bg-primary rounded-t transition-all duration-500"
                    style={{ 
                      height: `${(hour.entries / maxHourlyEntries) * 100}%`,
                      minHeight: hour.entries > 0 ? '4px' : '0'
                    }}
                  ></div>
                  <p className="text-muted-foreground text-[10px] mt-2 rotate-0">{hour.hour}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Ticket Type Breakdown */}
          <div className="panel p-5 rounded-2xl">
            <div className="flex items-center gap-2 mb-4">
              <Ticket className="text-primary" size={20} />
              <h3 className="font-semibold text-foreground">Par type de billet</h3>
            </div>
            <div className="space-y-4">
              {data.type_breakdown.length === 0 ? (
                <p className="text-muted-foreground text-center py-8">Aucun billet vendu</p>
              ) : (
                data.type_breakdown.map((type, idx) => (
                  <div key={idx}>
                    <div className="flex justify-between text-sm mb-1">
                      <span className="text-foreground font-medium">{type.type}</span>
                      <span className="text-muted-foreground">{type.scanned}/{type.total}</span>
                    </div>
                    <Progress 
                      value={(type.scanned / type.total) * 100}
                      className="h-2 bg-muted"
                    />
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        <div className="grid lg:grid-cols-3 gap-6">
          {/* Recent Entries */}
          <div className="panel p-5 rounded-2xl lg:col-span-2">
            <div className="flex items-center gap-2 mb-4">
              <CheckCircle className="text-success" size={20} />
              <h3 className="font-semibold text-foreground">Entrées récentes</h3>
            </div>
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {data.recent_entries.length === 0 ? (
                <p className="text-muted-foreground text-center py-8">Aucune entrée pour le moment</p>
              ) : (
                data.recent_entries.map((entry, idx) => (
                  <div 
                    key={idx}
                    className={`flex items-center justify-between p-3 rounded-xl bg-muted ${
                      idx === 0 ? 'animate-pulse bg-accent border border-primary/30' : ''
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <User className="text-muted-foreground" size={18} />
                      <div>
                        <p className="text-foreground text-sm">{entry.client_name || 'Client'}</p>
                        <p className="text-muted-foreground text-xs">{entry.ticket_type || 'Standard'}</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-success text-sm">{formatTime(entry.scanned_at)}</p>
                      <p className="text-muted-foreground text-xs">{entry.staff_name}</p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Staff Performance */}
          <div className="panel p-5 rounded-2xl">
            <div className="flex items-center gap-2 mb-4">
              <Shield className="text-warning" size={20} />
              <h3 className="font-semibold text-foreground">Performance Staff</h3>
            </div>
            <div className="space-y-3">
              {data.staff_performance.length === 0 ? (
                <p className="text-muted-foreground text-center py-8">Aucun scan enregistré</p>
              ) : (
                data.staff_performance.map((staff, idx) => (
                  <div 
                    key={idx}
                    className="flex items-center justify-between p-2 rounded-lg bg-muted"
                  >
                    <div className="flex items-center gap-2">
                      <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${
                        idx === 0 ? 'bg-gold text-navy' :
                        idx === 1 ? 'bg-secondary text-foreground' :
                        idx === 2 ? 'bg-train text-primary-foreground' :
                        'bg-muted text-foreground'
                      }`}>
                        {idx + 1}
                      </span>
                      <span className="text-foreground text-sm">{staff.staff_name}</span>
                    </div>
                    <span className="text-success font-medium">{staff.scans}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Duplicate Alerts */}
        {data.duplicate_alerts.length > 0 && (
          <div className="panel p-5 rounded-2xl border border-warning/30">
            <div className="flex items-center gap-2 mb-4">
              <AlertTriangle className="text-warning" size={20} />
              <h3 className="font-semibold text-warning">
                Alertes Doublons ({data.alert_count})
              </h3>
            </div>
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {data.duplicate_alerts.map((alert, idx) => (
                <div 
                  key={idx}
                  className="flex items-center justify-between p-3 rounded-xl bg-warning/10 border border-warning/30"
                >
                  <div className="flex items-center gap-3">
                    <AlertTriangle className="text-warning" size={18} />
                    <div>
                      <p className="text-foreground text-sm">{alert.client_name || 'Tentative'}</p>
                      <p className="text-warning text-xs">{alert.message}</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-warning text-sm">{formatTime(alert.scanned_at)}</p>
                    <p className="text-muted-foreground text-xs">Par: {alert.staff_name}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Event Info */}
        <div className="panel p-4 rounded-xl text-center">
          <p className="text-muted-foreground text-sm">
            {data.event.title} • {data.event.date} à {data.event.time} • {data.event.venue}
          </p>
        </div>
      </div>
    </div>
  );
};

export default OrganizerLiveDashboard;
