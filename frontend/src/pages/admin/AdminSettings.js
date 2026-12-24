import { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { 
  Settings, Percent, Wallet, Tag, FileText, Megaphone, 
  Plus, Trash2, Loader2, Save, Palette
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Textarea } from '../../components/ui/textarea';
import { Skeleton } from '../../components/ui/skeleton';
import { Switch } from '../../components/ui/switch';
import { useAuth } from '../../context/AuthContext';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '../../components/ui/tabs';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

const AdminSettings = () => {
  const { getAuthHeaders } = useAuth();
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState('general');
  const [categoryModal, setCategoryModal] = useState(false);
  const [newCategory, setNewCategory] = useState({ name: '', color: '#30D158' });

  const fetchSettings = useCallback(async () => {
    try {
      const response = await axios.get(`${API}/admin/settings`, {
        headers: getAuthHeaders()
      });
      setSettings(response.data);
    } catch (error) {
      console.error('Failed to fetch settings:', error);
    } finally {
      setLoading(false);
    }
  }, [getAuthHeaders]);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  const saveSettings = async (field, value) => {
    setSaving(true);
    try {
      await axios.put(
        `${API}/admin/settings?${field}=${encodeURIComponent(value)}`,
        {},
        { headers: getAuthHeaders() }
      );
      toast.success('Paramètre mis à jour');
      fetchSettings();
    } catch (error) {
      toast.error('Erreur lors de la sauvegarde');
    } finally {
      setSaving(false);
    }
  };

  const addCategory = async () => {
    if (!newCategory.name) return;
    setSaving(true);
    try {
      await axios.post(
        `${API}/admin/settings/categories?name=${encodeURIComponent(newCategory.name)}&color=${encodeURIComponent(newCategory.color)}`,
        {},
        { headers: getAuthHeaders() }
      );
      toast.success('Catégorie ajoutée');
      setCategoryModal(false);
      setNewCategory({ name: '', color: '#30D158' });
      fetchSettings();
    } catch (error) {
      toast.error('Erreur');
    } finally {
      setSaving(false);
    }
  };

  const deleteCategory = async (catId) => {
    if (!confirm('Supprimer cette catégorie?')) return;
    try {
      await axios.delete(`${API}/admin/settings/categories/${catId}`, {
        headers: getAuthHeaders()
      });
      toast.success('Catégorie supprimée');
      fetchSettings();
    } catch (error) {
      toast.error('Erreur');
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-12 w-64 rounded-xl" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
    );
  }

  if (!settings) return null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="font-display font-bold text-2xl md:text-3xl text-foreground mb-2">
          Configuration
        </h1>
        <p className="text-muted-foreground">Paramètres généraux de la plateforme</p>
      </div>

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="panel flex-wrap">
          <TabsTrigger value="general" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
            <Settings size={16} className="mr-2" />
            Général
          </TabsTrigger>
          <TabsTrigger value="categories" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
            <Tag size={16} className="mr-2" />
            Catégories
          </TabsTrigger>
          <TabsTrigger value="content" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
            <FileText size={16} className="mr-2" />
            Contenu
          </TabsTrigger>
          <TabsTrigger value="banner" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
            <Megaphone size={16} className="mr-2" />
            Bannière
          </TabsTrigger>
        </TabsList>

        {/* General Settings */}
        <TabsContent value="general" className="space-y-6 mt-6">
          <div className="panel p-6 rounded-xl space-y-6">
            <h3 className="font-semibold text-lg text-foreground flex items-center gap-2">
              <Percent className="text-warning" size={20} />
              Commission Plateforme
            </h3>
            
            <div className="grid md:grid-cols-2 gap-6">
              <div>
                <Label>Taux de commission global (%)</Label>
                <div className="flex gap-2 mt-2">
                  <Input
                    type="number"
                    defaultValue={settings.commission_rate}
                    min="0"
                    max="50"
                    step="0.5"
                    className="bg-muted border-border"
                    id="commission_rate" aria-label="Taux de commission en pourcentage"
                  />
                  <Button aria-label="Enregistrer" 
                    onClick={() => {
                      const val = document.getElementById('commission_rate').value;
                      saveSettings('commission_rate', val);
                    }}
                    disabled={saving}
                    className="bg-primary hover:bg-primary/90 text-primary-foreground"
                  >
                    {saving ? <Loader2 className="animate-spin" size={16} /> : <Save size={16} />}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  Commission prélevée sur chaque vente de billet
                </p>
              </div>

              <div>
                <Label>Retrait minimum (DJF)</Label>
                <div className="flex gap-2 mt-2">
                  <Input
                    type="number"
                    defaultValue={settings.min_withdrawal}
                    min="100"
                    step="100"
                    className="bg-muted border-border"
                    id="min_withdrawal" aria-label="Retrait minimum en DJF"
                  />
                  <Button aria-label="Enregistrer" 
                    onClick={() => {
                      const val = document.getElementById('min_withdrawal').value;
                      saveSettings('min_withdrawal', val);
                    }}
                    disabled={saving}
                    className="bg-primary hover:bg-primary/90 text-primary-foreground"
                  >
                    {saving ? <Loader2 className="animate-spin" size={16} /> : <Save size={16} />}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  Montant minimum pour une demande de retrait
                </p>
              </div>
            </div>
          </div>

          {/* Quick Stats */}
          <div className="panel p-6 rounded-xl">
            <h3 className="font-semibold text-lg text-foreground mb-4">Aperçu des Paramètres</h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="p-4 rounded-xl bg-muted">
                <p className="text-muted-foreground text-sm">Commission</p>
                <p className="font-mono font-bold text-xl text-warning">{settings.commission_rate}%</p>
              </div>
              <div className="p-4 rounded-xl bg-muted">
                <p className="text-muted-foreground text-sm">Retrait Min.</p>
                <p className="font-mono font-bold text-xl text-success">{settings.min_withdrawal} DJF</p>
              </div>
              <div className="p-4 rounded-xl bg-muted">
                <p className="text-muted-foreground text-sm">Catégories</p>
                <p className="font-mono font-bold text-xl text-primary">{settings.categories?.length || 0}</p>
              </div>
              <div className="p-4 rounded-xl bg-muted">
                <p className="text-muted-foreground text-sm">Bannière</p>
                <p className={`font-bold text-xl ${settings.banner_active ? 'text-success' : 'text-muted-foreground'}`}>
                  {settings.banner_active ? 'Active' : 'Inactive'}
                </p>
              </div>
            </div>
          </div>
        </TabsContent>

        {/* Categories */}
        <TabsContent value="categories" className="space-y-6 mt-6">
          <div className="panel p-6 rounded-xl">
            <div className="flex items-center justify-between mb-6">
              <h3 className="font-semibold text-lg text-foreground">Catégories d'Événements</h3>
              <Button 
                onClick={() => setCategoryModal(true)}
                className="bg-primary hover:bg-primary/90 text-primary-foreground gap-2"
              >
                <Plus size={18} />
                Ajouter
              </Button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {settings.categories?.map((cat) => (
                <div 
                  key={cat.id} 
                  className="flex items-center justify-between p-4 rounded-xl bg-muted group"
                >
                  <div className="flex items-center gap-3">
                    <div 
                      className="w-10 h-10 rounded-lg flex items-center justify-center"
                      style={{ backgroundColor: `${cat.color}20` }}
                    >
                      <Tag size={18} style={{ color: cat.color }} />
                    </div>
                    <div>
                      <p className="text-foreground font-medium">{cat.name}</p>
                      <p className="text-muted-foreground text-xs">{cat.id}</p>
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => deleteCategory(cat.id)}
                    aria-label={`Supprimer ${cat.name}`}
                    className="text-destructive hover:text-destructive"
                  >
                    <Trash2 size={16} />
                  </Button>
                </div>
              ))}
            </div>
          </div>
        </TabsContent>

        {/* Content */}
        <TabsContent value="content" className="space-y-6 mt-6">
          <div className="panel p-6 rounded-xl">
            <h3 className="font-semibold text-lg text-foreground mb-4">Conditions Générales de Vente</h3>
            <Textarea
              defaultValue={settings.terms_content}
              placeholder="Rédigez vos conditions générales de vente..."
              rows={8}
              className="bg-muted border-border"
              id="terms_content" aria-label="Conditions de vente"
            />
            <Button 
              onClick={() => {
                const val = document.getElementById('terms_content').value;
                saveSettings('terms_content', val);
              }}
              disabled={saving}
              className="mt-4 bg-primary hover:bg-primary/90 text-primary-foreground"
            >
              {saving ? <Loader2 className="animate-spin mr-2" size={16} /> : <Save size={16} className="mr-2" />}
              Enregistrer
            </Button>
          </div>

          <div className="panel p-6 rounded-xl">
            <h3 className="font-semibold text-lg text-foreground mb-4">Mentions Légales</h3>
            <Textarea
              defaultValue={settings.legal_content}
              placeholder="Rédigez vos mentions légales..."
              rows={8}
              className="bg-muted border-border"
              id="legal_content" aria-label="Mentions légales"
            />
            <Button 
              onClick={() => {
                const val = document.getElementById('legal_content').value;
                saveSettings('legal_content', val);
              }}
              disabled={saving}
              className="mt-4 bg-primary hover:bg-primary/90 text-primary-foreground"
            >
              {saving ? <Loader2 className="animate-spin mr-2" size={16} /> : <Save size={16} className="mr-2" />}
              Enregistrer
            </Button>
          </div>
        </TabsContent>

        {/* Banner */}
        <TabsContent value="banner" className="space-y-6 mt-6">
          <div className="panel p-6 rounded-xl">
            <div className="flex items-center justify-between mb-6">
              <div>
                <h3 className="font-semibold text-lg text-foreground">Bannière d'Annonce</h3>
                <p className="text-muted-foreground text-sm">Afficher un message sur toutes les pages</p>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-muted-foreground text-sm">{settings.banner_active ? 'Active' : 'Inactive'}</span>
                <Switch
                  aria-label="Afficher la bannière"
                  checked={settings.banner_active}
                  onCheckedChange={(checked) => saveSettings('banner_active', checked)}
                />
              </div>
            </div>

            <div>
              <Label>Texte de la bannière</Label>
              <Input
                defaultValue={settings.banner_text}
                placeholder="Ex: Nouveaux événements disponibles ! Profitez de -20% avec le code PROMO20"
                className="bg-muted border-border mt-2"
                id="banner_text" aria-label="Texte de la bannière"
              />
              <Button 
                onClick={() => {
                  const val = document.getElementById('banner_text').value;
                  saveSettings('banner_text', val);
                }}
                disabled={saving}
                className="mt-4 bg-primary hover:bg-primary/90 text-primary-foreground"
              >
                {saving ? <Loader2 className="animate-spin mr-2" size={16} /> : <Save size={16} className="mr-2" />}
                Enregistrer
              </Button>
            </div>

            {settings.banner_active && settings.banner_text && (
              <div className="mt-6 p-4 rounded-xl bg-accent border border-primary/30">
                <p className="text-sm text-foreground">
                  <strong>Aperçu:</strong> {settings.banner_text}
                </p>
              </div>
            )}
          </div>
        </TabsContent>
      </Tabs>

      {/* Add Category Modal */}
      <Dialog open={categoryModal} onOpenChange={setCategoryModal}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display">Nouvelle Catégorie</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 mt-4">
            <div>
              <Label>Nom de la catégorie</Label>
              <Input
                value={newCategory.name}
                onChange={(e) => setNewCategory({ ...newCategory, name: e.target.value })}
                placeholder="Ex: Théâtre"
              />
            </div>
            <div>
              <Label>Couleur</Label>
              <div className="flex items-center gap-3 mt-2">
                <input
                  type="color"
                  value={newCategory.color}
                  onChange={(e) => setNewCategory({ ...newCategory, color: e.target.value })}
                  className="w-12 h-12 rounded-lg cursor-pointer border-0"
                />
                <Input
                  value={newCategory.color}
                  onChange={(e) => setNewCategory({ ...newCategory, color: e.target.value })}
                  placeholder="#D4AF37"
                  className="flex-1"
                />
              </div>
            </div>
            <div className="flex justify-end gap-3 pt-4">
              <Button variant="outline" onClick={() => setCategoryModal(false)}>
                Annuler
              </Button>
              <Button 
                onClick={addCategory}
                disabled={saving || !newCategory.name}
                className="bg-primary hover:bg-primary/90 text-primary-foreground"
              >
                {saving ? <Loader2 className="animate-spin" size={16} /> : 'Ajouter'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminSettings;
