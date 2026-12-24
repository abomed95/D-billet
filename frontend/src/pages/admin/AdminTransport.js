import { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { 
  Train, Ship, Clock, DollarSign, MapPin, Save, Loader2, 
  Plus, Trash2, Edit2, X, Check, Calendar, Shield, User, Eye, EyeOff, Copy, RefreshCw
} from 'lucide-react';
import FerryCrossings from '../../components/admin/FerryCrossings';
import CapacityPanel from '../../components/admin/CapacityPanel';
import VehicleTypesPanel from '../../components/admin/VehicleTypesPanel';
import FarePanel from '../../components/admin/FarePanel';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Skeleton } from '../../components/ui/skeleton';
import { Switch } from '../../components/ui/switch';
import { useAuth } from '../../context/AuthContext';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '../../components/ui/dialog';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '../../components/ui/tabs';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../components/ui/alert-dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../components/ui/select';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

const AdminTransport = () => {
  const { getAuthHeaders } = useAuth();
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState('train');
  
  // Ferry schedule state
  const [ferrySchedule, setFerrySchedule] = useState([]);
  const [savingSchedule, setSavingSchedule] = useState(false);
  
  // Transport Staff state
  const [transportStaff, setTransportStaff] = useState([]);
  const [staffModal, setStaffModal] = useState({ open: false, mode: 'add' });
  const [staffForm, setStaffForm] = useState({ username: '', full_name: '', transport_type: 'both' });
  const [credentialsModal, setCredentialsModal] = useState({ open: false, username: '', password: '' });
  const [deleteStaffModal, setDeleteStaffModal] = useState({ open: false, staff: null });
  const [showPassword, setShowPassword] = useState(false);
  const [copiedField, setCopiedField] = useState(null);
  
  // Modal states
  
  // Form state

  const fetchSettings = useCallback(async () => {
    try {
      const response = await axios.get(`${API}/admin/transport/settings`, {
        headers: getAuthHeaders()
      });
      setSettings(response.data);
    } catch (error) {
      console.error('Failed to fetch settings:', error);
    } finally {
      setLoading(false);
    }
  }, [getAuthHeaders]);

  const fetchFerrySchedule = useCallback(async () => {
    try {
      const response = await axios.get(`${API}/admin/transport/ferry/schedule`, {
        headers: getAuthHeaders()
      });
      setFerrySchedule(response.data.schedule || []);
    } catch (error) {
      console.error('Failed to fetch ferry schedule:', error);
    }
  }, [getAuthHeaders]);

  const fetchTransportStaff = useCallback(async () => {
    try {
      const response = await axios.get(`${API}/admin/transport/staff`, {
        headers: getAuthHeaders()
      });
      setTransportStaff(response.data);
    } catch (error) {
      console.error('Failed to fetch transport staff:', error);
    }
  }, [getAuthHeaders]);

  useEffect(() => {
    fetchSettings();
    fetchFerrySchedule();
    fetchTransportStaff();
  }, [fetchFerrySchedule, fetchSettings, fetchTransportStaff]);

  const handleCreateStaff = async () => {
    if (!staffForm.username || !staffForm.full_name) {
      toast.error('Veuillez remplir tous les champs');
      return;
    }
    setSaving(true);
    try {
      const response = await axios.post(`${API}/admin/transport/staff`, staffForm, {
        headers: getAuthHeaders()
      });
      toast.success('Compte staff transport créé!');
      setCredentialsModal({ open: true, username: response.data.username, password: response.data.password });
      setStaffModal({ open: false, mode: 'add' });
      setStaffForm({ username: '', full_name: '', transport_type: 'both' });
      fetchTransportStaff();
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Erreur lors de la création');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStaffActive = async (staffId, currentActive) => {
    try {
      await axios.put(`${API}/admin/transport/staff/${staffId}`, { active: !currentActive }, {
        headers: getAuthHeaders()
      });
      toast.success(currentActive ? 'Compte désactivé' : 'Compte activé');
      fetchTransportStaff();
    } catch (error) {
      toast.error('Erreur lors de la mise à jour');
    }
  };

  const handleResetStaffPassword = async (staffId) => {
    try {
      const response = await axios.post(`${API}/admin/transport/staff/${staffId}/reset-password`, {}, {
        headers: getAuthHeaders()
      });
      setCredentialsModal({ open: true, username: response.data.username, password: response.data.new_password });
    } catch (error) {
      toast.error('Erreur lors de la réinitialisation');
    }
  };

  const handleDeleteStaff = async () => {
    if (!deleteStaffModal.staff) return;
    try {
      await axios.delete(`${API}/admin/transport/staff/${deleteStaffModal.staff.id}`, {
        headers: getAuthHeaders()
      });
      toast.success('Compte supprimé');
      setDeleteStaffModal({ open: false, staff: null });
      fetchTransportStaff();
    } catch (error) {
      toast.error('Erreur lors de la suppression');
    }
  };

  const copyToClipboard = (text, field) => {
    navigator.clipboard.writeText(text);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const setDay = (dayIndex, changes) =>
    setFerrySchedule((prev) => prev.map((day, index) => (index === dayIndex ? { ...day, ...changes } : day)));

  /** A day with one crossing keeps its fields on the day itself, several go in `routes`. */
  const setCrossings = (dayIndex, crossings) =>
    setDay(dayIndex, {
      destination: crossings.map((crossing) => crossing.destination).join('/'),
      departure_time: crossings[0].departure_time,
      return_time: crossings[0].return_time,
      routes: crossings.length > 1 ? crossings : [],
    });

  const saveFerrySchedule = async () => {
    setSavingSchedule(true);
    try {
      await axios.put(
        `${API}/admin/transport/ferry/schedule`,
        { schedule: ferrySchedule },
        { headers: getAuthHeaders() }
      );
      toast.success('Planning hebdomadaire mis à jour!');
      fetchSettings(); // Refresh main settings to sync
    } catch (error) {
      toast.error('Erreur lors de la sauvegarde du planning');
      console.error('Save schedule error:', error);
    } finally {
      setSavingSchedule(false);
    }
  };

  const saveTrainSettings = async (updates) => {
    setSaving(true);
    try {
      const params = new URLSearchParams();
      Object.entries(updates).forEach(([key, value]) => {
        if (value !== undefined && value !== null) {
          params.append(key, value);
        }
      });
      
      await axios.put(
        `${API}/admin/transport/train?${params.toString()}`,
        {},
        { headers: getAuthHeaders() }
      );
      toast.success('Paramètres Train mis à jour');
      fetchSettings();
    } catch (error) {
      toast.error('Erreur lors de la sauvegarde');
    } finally {
      setSaving(false);
    }
  };

  const saveFerrySettings = async (updates) => {
    setSaving(true);
    try {
      const params = new URLSearchParams();
      Object.entries(updates).forEach(([key, value]) => {
        if (value !== undefined && value !== null) {
          params.append(key, value);
        }
      });
      
      await axios.put(
        `${API}/admin/transport/ferry?${params.toString()}`,
        {},
        { headers: getAuthHeaders() }
      );
      toast.success('Paramètres Ferry mis à jour');
      fetchSettings();
    } catch (error) {
      toast.error('Erreur lors de la sauvegarde');
    } finally {
      setSaving(false);
    }
  };

  const formatPrice = (price) => {
    return new Intl.NumberFormat('fr-DJ').format(price) + ' DJF';
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-12 w-64 rounded-xl" />
        <Skeleton className="h-96 rounded-xl" />
      </div>
    );
  }

  if (!settings) return null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="font-display font-bold text-2xl md:text-3xl text-foreground mb-2">
          Train et ferry
        </h1>
        <p className="text-muted-foreground">Service, horaires et tarifs proposés aux voyageurs</p>
      </div>

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="panel">
          <TabsTrigger value="train" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground gap-2">
            <Train size={18} />
            Train
          </TabsTrigger>
          <TabsTrigger value="ferry" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground gap-2">
            <Ship size={18} />
            Ferry
          </TabsTrigger>
          <TabsTrigger value="staff" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground gap-2">
            <Shield size={18} />
            Staff Transport
          </TabsTrigger>
        </TabsList>

        {/* Train Settings */}
        <TabsContent value="train" className="space-y-6 mt-6">
          {/* Status Card */}
          <div className={`panel p-6 rounded-xl border-2 ${settings.train.active ? 'border-primary/30' : 'border-destructive/30'}`}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4">
                <div className={`w-14 h-14 rounded-xl flex items-center justify-center ${settings.train.active ? 'bg-accent' : 'bg-destructive/10'}`}>
                  <Train className={settings.train.active ? 'text-success' : 'text-destructive'} size={28} />
                </div>
                <div>
                  <h3 className="text-foreground font-semibold text-lg">Service Train</h3>
                  <p className="text-muted-foreground text-sm">Djibouti ↔ Ali Sabieh</p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className={`font-medium ${settings.train.active ? 'text-success' : 'text-destructive'}`}>
                  {settings.train.active ? 'Actif' : 'Suspendu'}
                </span>
                <Switch
                  aria-label="Service train"
                  checked={settings.train.active}
                  onCheckedChange={(checked) => saveTrainSettings({ active: checked })}
                />
              </div>
            </div>
          </div>

          {/* Train Schedule Info */}
          <div className="panel p-6 rounded-xl">
            <h3 className="font-semibold text-lg text-foreground mb-4 flex items-center gap-2">
              <Clock className="text-warning" size={20} />
              Horaires & Planning
            </h3>
            
            <div className="grid md:grid-cols-2 gap-6">
              <div>
                <Label htmlFor="train_departure">Heure de départ</Label>
                <div className="flex gap-2 mt-2">
                  <Input
                    type="time"
                    defaultValue={settings.train.departure_time}
                    className="bg-muted border-border"
                    id="train_departure"
                  />
                  <Button aria-label="Enregistrer" 
                    onClick={() => {
                      const val = document.getElementById('train_departure').value;
                      saveTrainSettings({ departure_time: val });
                    }}
                    disabled={saving}
                    className="bg-primary hover:bg-primary/90 text-primary-foreground"
                  >
                    {saving ? <Loader2 className="animate-spin" size={16} /> : <Save size={16} />}
                  </Button>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-muted">
                <p className="text-muted-foreground text-sm mb-2">Règles de circulation</p>
                <ul className="text-foreground text-sm space-y-1">
                  <li>• <span className="font-semibold text-foreground">Jours impairs :</span> Djibouti → Ali Sabieh</li>
                  <li>• <span className="font-semibold text-foreground">Jours pairs :</span> Ali Sabieh → Djibouti</li>
                </ul>
              </div>
            </div>
          </div>

          <FarePanel service="train" price={settings.train.price} onSaved={fetchSettings} />
          <CapacityPanel service="train" seats={settings.train.max_passengers_per_trip} onSaved={fetchSettings} />
        </TabsContent>

        {/* Ferry Settings */}
        <TabsContent value="ferry" className="space-y-6 mt-6">
          {/* Status Card */}
          <div className={`panel p-6 rounded-xl border-2 ${settings.ferry.active ? 'border-primary/30' : 'border-destructive/30'}`}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4">
                <div className={`w-14 h-14 rounded-xl flex items-center justify-center ${settings.ferry.active ? 'bg-accent' : 'bg-destructive/10'}`}>
                  <Ship className={settings.ferry.active ? 'text-success' : 'text-destructive'} size={28} />
                </div>
                <div>
                  <h3 className="text-foreground font-semibold text-lg">Service Ferry</h3>
                  <p className="text-muted-foreground text-sm">Djibouti ↔ Tadjoura / Obock</p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className={`font-medium ${settings.ferry.active ? 'text-success' : 'text-destructive'}`}>
                  {settings.ferry.active ? 'Actif' : 'Suspendu'}
                </span>
                <Switch
                  aria-label="Service ferry"
                  checked={settings.ferry.active}
                  onCheckedChange={(checked) => saveFerrySettings({ active: checked })}
                />
              </div>
            </div>
          </div>

          {/* Ferry Weekly Schedule - Editable */}
          <div className="panel p-6 rounded-xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-semibold text-lg text-foreground flex items-center gap-2">
                <Calendar className="text-primary" size={20} />
                Planning Hebdomadaire
              </h3>
              <Button 
                onClick={saveFerrySchedule}
                disabled={savingSchedule}
                className="bg-primary hover:bg-primary/90 text-primary-foreground gap-2"
                data-testid="save-ferry-schedule-btn"
              >
                {savingSchedule ? <Loader2 className="animate-spin" size={16} /> : <Save size={16} />}
                Sauvegarder le planning
              </Button>
            </div>
            
            <div className="space-y-3">
              {ferrySchedule.map((day, index) => (
                <div 
                  key={day.day}
                  data-testid={`ferry-day-${day.day}`}
                  className={`p-4 rounded-xl transition-all ${
                    day.active 
                      ? 'bg-muted border border-border' 
                      : 'bg-destructive/10 border border-destructive/30'
                  }`}
                >
                  <div className="flex flex-col lg:flex-row lg:items-center gap-4">
                    {/* Day name + Toggle */}
                    <div className="flex items-center gap-3 min-w-[140px]">
                      <Switch
                  aria-label={`Service du ${day.day_label.toLowerCase()}`}
                        checked={day.active}
                        onCheckedChange={(checked) => setDay(index, { active: checked, ...(checked && !day.destination ? { destination: 'Tadjoura', departure_time: '08:00', return_time: '12:00' } : {}) })}
                        data-testid={`ferry-toggle-${day.day}`}
                      />
                      <span className={`font-medium ${day.active ? 'text-foreground' : 'text-destructive'}`}>
                        {day.day_label}
                      </span>
                    </div>
                    
                    {day.active ? (
                      <FerryCrossings day={day} onChange={(crossings) => setCrossings(index, crossings)} />
                    ) : (
                      <span className="text-destructive text-sm italic">Service fermé ce jour</span>
                    )}
                  </div>
                </div>
              ))}
              
              {ferrySchedule.length === 0 && (
                <div className="text-center py-8 text-muted-foreground">
                  <Loader2 className="animate-spin mx-auto mb-2" size={24} />
                  Chargement du planning...
                </div>
              )}
            </div>
            
            {/* Legend */}
            <div className="mt-4 pt-4 border-t border-border">
              <p className="text-muted-foreground text-xs">
                Le planning enregistré est celui que voient et réservent les voyageurs.
              </p>
            </div>
          </div>

          <FarePanel service="ferry" price={settings.ferry.passenger_price} onSaved={fetchSettings} />
          <CapacityPanel service="ferry" seats={settings.ferry.max_passengers_per_trip} vehicles={settings.ferry.max_vehicles_per_trip} onSaved={fetchSettings} />
          <VehicleTypesPanel />
        </TabsContent>

        {/* Staff Transport Tab */}
        <TabsContent value="staff" className="space-y-6 mt-6">
          {/* Header */}
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-xl font-semibold text-foreground flex items-center gap-2">
                <Shield className="text-warning" size={24} />
                Staff Contrôle d'Accès Transport
              </h2>
              <p className="text-muted-foreground text-sm">Agents de sécurité pour le train et ferry</p>
            </div>
            <Button
              onClick={() => setStaffModal({ open: true, mode: 'add' })}
              className="bg-primary hover:bg-primary/90 text-primary-foreground gap-2"
            >
              <Plus size={18} />
              Créer un compte
            </Button>
          </div>

          {/* Stats */}
          <div className="grid grid-cols-3 gap-4">
            <div className="panel p-4 rounded-xl text-center">
              <p className="text-3xl font-bold text-foreground">{transportStaff.length}</p>
              <p className="text-muted-foreground text-sm">Total Agents</p>
            </div>
            <div className="panel p-4 rounded-xl text-center">
              <p className="text-3xl font-bold text-success">{transportStaff.filter(s => s.active).length}</p>
              <p className="text-muted-foreground text-sm">Actifs</p>
            </div>
            <div className="panel p-4 rounded-xl text-center">
              <p className="text-3xl font-bold text-destructive">{transportStaff.filter(s => !s.active).length}</p>
              <p className="text-muted-foreground text-sm">Inactifs</p>
            </div>
          </div>

          {/* Staff List */}
          <div className="panel rounded-2xl overflow-hidden">
            <div className="p-4 border-b border-border">
              <h3 className="font-semibold text-foreground">Liste des agents</h3>
            </div>
            
            {transportStaff.length === 0 ? (
              <div className="p-12 text-center">
                <Shield className="text-muted-foreground mx-auto mb-4" size={48} />
                <p className="text-muted-foreground mb-4">Aucun agent créé</p>
                <Button onClick={() => setStaffModal({ open: true, mode: 'add' })} className="bg-primary hover:bg-primary/90 text-primary-foreground">
                  Créer le premier agent
                </Button>
              </div>
            ) : (
              <div className="divide-y divide-border">
                {transportStaff.map(staff => (
                  <div key={staff.id} className="p-4 hover:bg-muted transition-colors">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-4">
                        <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${
                          staff.active ? 'bg-accent' : 'bg-destructive/10'
                        }`}>
                          <Shield className={staff.active ? 'text-success' : 'text-destructive'} size={24} />
                        </div>
                        <div>
                          <p className="text-foreground font-semibold">{staff.full_name}</p>
                          <p className="text-muted-foreground text-sm">@{staff.username}</p>
                        </div>
                      </div>
                      
                      <div className="flex items-center gap-4">
                        {/* Transport Type Badge */}
                        <div className={`px-3 py-1 rounded-full text-sm font-medium ${
                          staff.transport_type === 'both' ? 'bg-accent text-primary' :
                          staff.transport_type === 'train' ? 'bg-warning/10 text-warning' :
                          'bg-accent text-primary'
                        }`}>
                          {staff.transport_type === 'both' ? 'Train & Ferry' :
                           staff.transport_type === 'train' ? 'Train' : 'Ferry'}
                        </div>
                        
                        {/* Active Toggle */}
                        <div className="flex items-center gap-2">
                          <span className={`text-sm ${staff.active ? 'text-success' : 'text-destructive'}`}>
                            {staff.active ? 'Actif' : 'Inactif'}
                          </span>
                          <Switch
                  aria-label={`Compte de ${staff.full_name} actif`}
                            checked={staff.active}
                            onCheckedChange={() => handleToggleStaffActive(staff.id, staff.active)}
                          />
                        </div>
                        
                        {/* Actions */}
                        <Button aria-label="Réinitialiser le mot de passe" variant="ghost" size="sm" onClick={() => handleResetStaffPassword(staff.id)} className="text-primary">
                          <RefreshCw size={16} />
                        </Button>
                        <Button aria-label="Supprimer" variant="ghost" size="sm" onClick={() => setDeleteStaffModal({ open: true, staff })} className="text-destructive">
                          <Trash2 size={16} />
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </TabsContent>
      </Tabs>

      {/* Create Staff Modal */}
      <Dialog open={staffModal.open} onOpenChange={(open) => !open && setStaffModal({ ...staffModal, open: false })}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display flex items-center gap-2">
              <Shield className="text-warning" size={24} />
              Créer un agent transport
            </DialogTitle>
            <DialogDescription>
              Cet agent pourra scanner les billets train et/ou ferry
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4 mt-4">
            <div>
              <Label>Nom complet</Label>
              <Input
                value={staffForm.full_name}
                onChange={(e) => setStaffForm({ ...staffForm, full_name: e.target.value })}
                placeholder="Ex: Mohamed Ali"
                className="mt-1"
              />
            </div>
            
            <div>
              <Label>Identifiant de connexion</Label>
              <Input
                value={staffForm.username}
                onChange={(e) => setStaffForm({ ...staffForm, username: e.target.value.toLowerCase().replace(/\s/g, '_') })}
                placeholder="Ex: mohamed_transport"
                className="mt-1"
              />
            </div>
            
            <div>
              <Label>Type de transport autorisé</Label>
              <Select value={staffForm.transport_type} onValueChange={(v) => setStaffForm({ ...staffForm, transport_type: v })}>
                <SelectTrigger className="mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="both">Train & Ferry</SelectItem>
                  <SelectItem value="train">Train uniquement</SelectItem>
                  <SelectItem value="ferry">Ferry uniquement</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex justify-end gap-3 pt-4">
              <Button variant="outline" onClick={() => setStaffModal({ open: false, mode: 'add' })}>
                Annuler
              </Button>
              <Button 
                onClick={handleCreateStaff}
                disabled={saving}
                className="bg-primary hover:bg-primary/90 text-primary-foreground"
              >
                {saving ? <Loader2 className="animate-spin" size={16} /> : 'Créer le compte'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Staff Credentials Modal */}
      <Dialog open={credentialsModal.open} onOpenChange={(open) => !open && setCredentialsModal({ ...credentialsModal, open: false })}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display text-success flex items-center gap-2">
              <Check size={24} />
              Identifiants du compte
            </DialogTitle>
            <DialogDescription>
              Notez ces informations, le mot de passe ne sera plus affiché!
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4 mt-4">
            <div className="p-4 rounded-xl bg-warning/10 border border-warning/30">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <p className="text-muted-foreground text-sm">Identifiant</p>
                  <p className="text-foreground font-mono text-lg">{credentialsModal.username}</p>
                </div>
                <Button aria-label="Copier" variant="ghost" size="sm" onClick={() => copyToClipboard(credentialsModal.username, 'username')}>
                  {copiedField === 'username' ? <Check size={16} className="text-success" /> : <Copy size={16} />}
                </Button>
              </div>
              
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-muted-foreground text-sm">Mot de passe</p>
                  <p className="text-foreground font-mono text-lg">
                    {showPassword ? credentialsModal.password : '••••••••'}
                  </p>
                </div>
                <div className="flex gap-1">
                  <Button aria-label="Afficher le mot de passe" variant="ghost" size="sm" onClick={() => setShowPassword(!showPassword)}>
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </Button>
                  <Button aria-label="Copier" variant="ghost" size="sm" onClick={() => copyToClipboard(credentialsModal.password, 'password')}>
                    {copiedField === 'password' ? <Check size={16} className="text-success" /> : <Copy size={16} />}
                  </Button>
                </div>
              </div>
            </div>
            
            <p className="text-muted-foreground text-sm text-center">
              Connexion sur <span className="text-warning">/staff/login</span>
            </p>

            <Button 
              onClick={() => setCredentialsModal({ open: false, username: '', password: '' })}
              className="w-full bg-primary hover:bg-primary/90 text-primary-foreground"
            >
              J'ai noté les identifiants
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete Staff Confirmation */}
      <AlertDialog open={deleteStaffModal.open} onOpenChange={(open) => !open && setDeleteStaffModal({ ...deleteStaffModal, open: false })}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-destructive flex items-center gap-2">
              <Trash2 size={20} />
              Supprimer l'agent
            </AlertDialogTitle>
            <AlertDialogDescription>
              Supprimer le compte de <strong className="text-foreground">{deleteStaffModal.staff?.full_name}</strong>?
              <br />Cette action est irréversible.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteStaff} className="bg-destructive text-primary-foreground hover:bg-destructive/90">
              Supprimer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default AdminTransport;
