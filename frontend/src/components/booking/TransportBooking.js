import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { ArrowLeft, ArrowRight, CalendarX2, Car, Clock, Globe, Megaphone, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { API_BASE, isPrerender } from '../../lib/api';
import { apiError, isPaymentUncertain } from '../../lib/apiError';
import { formatDayLong, formatPrice, plural } from '../../lib/format';
import { usePaymentConfig } from '../../lib/usePaymentConfig';
import EmptyState from '../EmptyState';
import Confirmation from './Confirmation';
import DateStrip from './DateStrip';
import Field from './Field';
import PaymentFields from './PaymentFields';
import PaymentUncertain from './PaymentUncertain';
import PriceLines from './PriceLines';
import PromoField from './PromoField';
import Steps from './Steps';
import Waiting from './Waiting';

const STEPS = ['Trajet', 'Voyageurs', 'Paiement'];
const MAX_PASSENGERS = 10;
const PAGE_DAYS = 14;

const emptyPassenger = () => ({ full_name: '', phone: '', passport_or_cni: '', age: '' });
const digits = (value) => value.replace(/\D/g, '');
const tripKey = (trip) => `${trip.departure}-${trip.arrival}-${trip.departure_time}`;

/** Ferry trips keep their island town both ways; a train goes to its arrival. */
const destinationOf = (trip) => trip.destination || trip.arrival;

const FEW_SEATS = 20;

/** Says when a departure is full or nearly so; stays quiet otherwise. */
const TripSeats = ({ trip }) => {
  const { seats_remaining: seats, vehicles_remaining: vehicles } = trip;
  if (seats === 0) return <span className="badge badge-danger mt-2">Complet</span>;
  if (seats == null || (seats > FEW_SEATS && vehicles !== 0)) return null;
  return (
    <span className="mt-2 flex flex-wrap gap-2">
      {seats <= FEW_SEATS && <span className="badge badge-warning">Plus que {plural(seats, 'place')}</span>}
      {vehicles === 0 && <span className="badge badge-neutral">Complet pour les véhicules</span>}
    </span>
  );
};

/**
 * The whole train or ferry purchase, from the date to the confirmed tickets.
 * Trips, times and prices all come from the API: nothing here restates a
 * timetable, which is how the train page once contradicted its own API.
 */
const TransportBooking = ({ service, children }) => {
  const isFerry = service === 'ferry';
  const { user, token, createGuestSession } = useAuth();
  const [params] = useSearchParams();
  const payment = usePaymentConfig();
  const topRef = useRef(null);
  const sending = useRef(false);

  const [days, setDays] = useState([]);
  const [calendar, setCalendar] = useState('loading'); // loading | ready | error | closed
  const [loadingMore, setLoadingMore] = useState(false);
  const [destination, setDestination] = useState(params.get('destination') || '');
  const [date, setDate] = useState('');
  const [trip, setTrip] = useState(null);
  const [details, setDetails] = useState(null); // ferry: capacity, vehicles, child age

  const [step, setStep] = useState(0);
  const [passengers, setPassengers] = useState(() => {
    const count = Math.min(MAX_PASSENGERS, Math.max(1, parseInt(params.get('passagers'), 10) || 1));
    return Array.from({ length: count }, emptyPassenger);
  });
  const [vehicles, setVehicles] = useState([]);
  const [payerPhone, setPayerPhone] = useState('');
  const [promo, setPromo] = useState(null);
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState('');
  const [uncertain, setUncertain] = useState(null); // { message } once a debit may have gone through
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const wantedDate = params.get('date');

  const loadDays = useCallback(
    async (start) => {
      const query = new URLSearchParams({ days: String(PAGE_DAYS), ...(start ? { start } : {}) });
      const { data } = await axios.get(`${API_BASE}/${service}/calendar?${query}`);
      return data;
    },
    [service]
  );

  const loadCalendar = useCallback(async () => {
    setCalendar('loading');
    try {
      const first = await loadDays();
      if (first.on_sale === false) {
        setCalendar('closed');
        return;
      }
      let list = first.days;
      if (wantedDate && !list.some((day) => day.date === wantedDate) && wantedDate > list[0].date) {
        list = (await loadDays(wantedDate)).days;
      }
      setDays(list);
      setCalendar('ready');
      const wanted = list.find((day) => day.date === wantedDate && day.has_service);
      const open = list.find((day) => day.has_service && day.trips.some((item) => item.seats_remaining !== 0));
      setDate((wanted || open || list.find((day) => day.has_service))?.date || '');
    } catch {
      setCalendar('error');
    }
  }, [loadDays, wantedDate]);

  useEffect(() => {
    if (!isPrerender) loadCalendar();
  }, [loadCalendar]);

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const last = new Date(`${days[days.length - 1].date}T12:00:00Z`);
      last.setUTCDate(last.getUTCDate() + 1);
      const { days: more } = await loadDays(last.toISOString().slice(0, 10));
      setDays((current) => [...current, ...more]);
    } catch (error) {
      setFailure(apiError(error, 'Impossible de charger plus de dates.'));
    } finally {
      setLoadingMore(false);
    }
  };

  // A day is only usable when a trip matches the chosen destination.
  const visibleDays = useMemo(
    () =>
      days.map((day) => {
        const trips = day.trips.filter((item) => !destination || destinationOf(item) === destination);
        return { ...day, trips, has_service: day.has_service && trips.length > 0 };
      }),
    [days, destination]
  );
  const destinations = useMemo(
    () => [...new Set(days.flatMap((day) => day.trips.map(destinationOf)))].sort(),
    [days]
  );
  const selectedDay = visibleDays.find((day) => day.date === date);
  const chooseDestination = (name) => {
    setDestination(name);
    setTrip(null);
  };
  // A destination is not served every day: move on to the first day it is.
  useEffect(() => {
    if (!destination || selectedDay?.has_service) return;
    const next = visibleDays.find((day) => day.has_service && day.trips.some((item) => item.seats_remaining !== 0));
    if (next) setDate(next.date);
  }, [destination, selectedDay, visibleDays]);
  // The calendar may be a few minutes old: prefer the seat counts just fetched.
  const trips = useMemo(
    () => (selectedDay?.has_service ? selectedDay.trips : []).map((item) => details?.trips?.find((fresh) => tripKey(fresh) === tripKey(item)) || item),
    [selectedDay, details]
  );

  useEffect(() => {
    if (!date) return undefined;
    setTrip(null);
    setDetails(null);
    let active = true;
    axios
      .get(`${API_BASE}/${service}/trips?date=${date}`)
      .then(({ data }) => active && setDetails(data))
      .catch(() => undefined); // the booking call checks everything again
    return () => {
      active = false;
    };
  }, [date, service]);

  // One departure only: no need to make the customer pick it.
  useEffect(() => {
    if (!trip) {
      if (trips.length === 1 && trips[0].seats_remaining !== 0) setTrip(trips[0]);
      return;
    }
    const current = trips.find((item) => tripKey(item) === tripKey(trip));
    if (current && current !== trip) setTrip(current.seats_remaining === 0 ? null : current);
  }, [trip, trips]);

  const childFreeAge = details?.child_free_age ?? 0;
  const vehicleTypes = (details?.vehicle_types || []).filter((type) => type.price > 0);
  const isFree = (passenger) => isFerry && passenger.age !== '' && Number(passenger.age) < childFreeAge;

  // null: the operator has not set a limit for this service.
  const seatsLeft = trip?.seats_remaining ?? null;
  const vehiclesLeft = trip?.vehicles_remaining ?? null;
  const maxPassengers = seatsLeft === null ? MAX_PASSENGERS : Math.min(MAX_PASSENGERS, seatsLeft);
  const tooMany = passengers.length > maxPassengers || (vehiclesLeft !== null && vehicles.length > vehiclesLeft);

  const unitPrice = trip?.price || 0;
  const paying = passengers.filter((passenger) => !isFree(passenger)).length;
  const free = passengers.length - paying;
  const vehiclePrice = (vehicle) => vehicleTypes.find((type) => type.type === vehicle.vehicle_type)?.price || 0;
  const subtotal = paying * unitPrice + vehicles.reduce((sum, vehicle) => sum + vehiclePrice(vehicle), 0);
  const discount = !promo
    ? 0
    : promo.discount_type === 'percentage'
      ? Math.floor((subtotal * promo.discount_value) / 100)
      : Math.min(subtotal, promo.discount_value || 0);
  const total = Math.max(0, subtotal - discount);
  const lines = [
    ...(paying ? [{ label: `${plural(paying, isFerry ? 'adulte' : 'voyageur')} × ${formatPrice(unitPrice)}`, amount: paying * unitPrice }] : []),
    ...(free ? [{ label: plural(free, 'enfant'), amount: 0 }] : []),
    ...vehicles
      .filter((vehicle) => vehicle.vehicle_type)
      .map((vehicle, index) => ({ label: `Véhicule ${index + 1}${vehicle.plate_number ? ` (${vehicle.plate_number})` : ''}`, amount: vehiclePrice(vehicle) })),
  ];

  const goTo = (next) => {
    setStep(next);
    setFailure('');
    requestAnimationFrame(() => {
      topRef.current?.scrollIntoView({ block: 'start' });
      topRef.current?.focus({ preventScroll: true });
    });
  };

  const setPassenger = (index, field, value) => {
    setPassengers((list) => list.map((item, i) => (i === index ? { ...item, [field]: value } : item)));
    setErrors((current) => ({ ...current, [`p${index}.${field}`]: undefined }));
  };
  const setVehicle = (index, field, value) => {
    setVehicles((list) => list.map((item, i) => (i === index ? { ...item, [field]: value } : item)));
    setErrors((current) => ({ ...current, [`v${index}.${field}`]: undefined }));
  };

  const checkTravellers = () => {
    const found = {};
    passengers.forEach((passenger, index) => {
      if (passenger.full_name.trim().length < 3) found[`p${index}.full_name`] = 'Indiquez le nom complet, comme sur la pièce d’identité.';
      if (passenger.passport_or_cni.trim().length < 3) found[`p${index}.passport_or_cni`] = 'Indiquez le numéro de la pièce d’identité.';
      const phone = digits(passenger.phone);
      if ((index === 0 || phone) && phone.length < 8) found[`p${index}.phone`] = 'Indiquez un numéro à 8 chiffres au moins.';
      if (passenger.age !== '' && !(Number(passenger.age) >= 0 && Number(passenger.age) <= 120)) found[`p${index}.age`] = 'Indiquez un âge entre 0 et 120.';
    });
    vehicles.forEach((vehicle, index) => {
      if (!vehicle.vehicle_type) found[`v${index}.vehicle_type`] = 'Choisissez un type de véhicule.';
      if (vehicle.plate_number.trim().length < 2) found[`v${index}.plate_number`] = 'Indiquez l’immatriculation.';
    });
    setErrors(found);
    if (Object.keys(found).length) {
      requestAnimationFrame(() => document.querySelector('[aria-invalid="true"]')?.focus());
      return false;
    }
    return true;
  };

  const toPayment = () => {
    if (tooMany || !checkTravellers()) return;
    if (!payerPhone) setPayerPhone(passengers[0].phone);
    goTo(2);
  };

  const applyPromo = async (code) => {
    try {
      const { data } = await axios.get(
        `${API_BASE}/transport/promo-codes/${encodeURIComponent(code)}/validate?transport_type=${service}`
      );
      setPromo(data);
    } catch (error) {
      throw new Error(apiError(error, 'Ce code promo n’est pas valable.'));
    }
  };

  const book = async () => {
    // A ref, not state: two taps in the same frame must not book twice.
    if (sending.current) return;
    if (total > 0 && payment.status === 'live' && payment.flow === 'wallet' && digits(payerPhone).length < 8) {
      setErrors({ payer: 'Indiquez le numéro Waafi à débiter.' });
      return;
    }
    sending.current = true;
    setBusy(true);
    setFailure('');
    const lead = passengers[0];
    try {
      const session = user && token ? token : (await createGuestSession(lead.phone.trim(), lead.full_name.trim())).token;
      const { data } = await axios.post(
        `${API_BASE}/${service}/book`,
        {
          date,
          ...(isFerry
            ? {
                destination: trip.destination,
                trip_type: trip.trip_type,
                vehicles: vehicles.map((vehicle) => ({ ...vehicle, plate_number: vehicle.plate_number.trim() })),
              }
            : { departure: trip.departure, arrival: trip.arrival }),
          passengers: passengers.map((passenger) => ({
            full_name: passenger.full_name.trim(),
            passport_or_cni: passenger.passport_or_cni.trim(),
            phone: passenger.phone.trim() || lead.phone.trim(),
            ...(isFerry && passenger.age !== '' ? { age: Number(passenger.age) } : {}),
          })),
          payment_method: 'waafi',
          payer_phone: payerPhone.trim() || undefined,
          promo_code: promo?.code || null,
        },
        { headers: { Authorization: `Bearer ${session}` } }
      );
      if (data.requires_payment) {
        window.location.assign(data.payment_url);
        return; // stay on the waiting screen until the browser leaves
      }
      setResult(data);
      topRef.current?.scrollIntoView({ block: 'start' });
    } catch (error) {
      if (total > 0 && payment.status === 'live' && isPaymentUncertain(error)) setUncertain({ message: error.response?.data?.detail });
      else setFailure(apiError(error, 'La réservation n’a pas abouti. Réessayez.'));
    }
    sending.current = false;
    setBusy(false);
  };

  if (calendar === 'closed') {
    return (
      <div className="container-page max-w-3xl py-10 md:py-14" data-testid="not-on-sale">
        <EmptyState icon={CalendarX2} title="Train non disponible pour le moment" action={<Link to="/ferry" className="btn btn-primary">Voir le ferry</Link>}>
          Nous ne vendons pas de billets de train actuellement. Si vous avez déjà un billet, retrouvez-le dans <Link to="/my-tickets" className="link">vos billets</Link>.
        </EmptyState>
      </div>
    );
  }

  if (result) {
    return (
      <div ref={topRef} className="container-page py-10 md:py-14">
        <Confirmation tickets={result.tickets} vehicles={result.vehicles} amount={result.final_total ?? result.total} simulated={payment.status === 'simulated' && (result.final_total ?? result.total) > 0} reference={result.reference_id} />
      </div>
    );
  }

  const summary = trip && (
    <div className="surface p-5">
      <h2 className="title-3">Votre voyage</h2>
      <p className="mt-3 flex items-center gap-2 font-bold">{trip.departure} <ArrowRight size={16} aria-label="vers" /> {trip.arrival}</p>
      <p className="mt-1 text-sm text-muted-foreground">{formatDayLong(date)}, départ à {trip.departure_time}{trip.arrival_time && `, arrivée à ${trip.arrival_time}`}</p>
      <div className="mt-4 border-t border-border pt-4"><PriceLines lines={lines} discount={discount} total={total} /></div>
    </div>
  );

  return (
    <div className="container-page py-8 md:py-12">
      {busy && <Waiting paying={payment.status === 'live' && total > 0} />}
      <div className="grid items-start gap-8 grid-cols-1 lg:grid-cols-[1fr_340px]">
        <div ref={topRef} tabIndex={-1} className="min-w-0 scroll-mt-24 space-y-8 outline-none">
          <Steps steps={STEPS} current={step} />

          {step === 0 && (
            <section className="space-y-6" aria-label="Choix du trajet">
              {calendar === 'loading' && (
                <div className="space-y-4" role="status" aria-label="Chargement des départs">
                  <div className="h-20 animate-pulse rounded-xl bg-secondary" />
                  <div className="h-28 animate-pulse rounded-xl bg-secondary" />
                </div>
              )}
              {calendar === 'error' && (
                <EmptyState icon={CalendarX2} title="Départs indisponibles" action={<button type="button" onClick={loadCalendar} className="btn btn-primary">Réessayer</button>}>
                  Nous n'arrivons pas à charger les départs. Vérifiez votre connexion.
                </EmptyState>
              )}
              {calendar === 'ready' && (
                <>
                  {destinations.length > 1 && (
                    <div>
                      <h2 className="title-3 mb-3">Destination</h2>
                      <div className="flex flex-wrap gap-2">
                        {['', ...destinations].map((name) => (
                          <button key={name || 'all'} type="button" className="chip" aria-pressed={destination === name} onClick={() => chooseDestination(name)}>
                            {name || 'Toutes'}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <div>
                    <h2 className="title-3 mb-3">Date de départ</h2>
                    <DateStrip days={visibleDays} value={date} onChange={setDate} onMore={days.length < 60 ? loadMore : null} loadingMore={loadingMore} />
                  </div>
                  {(details?.announcements || []).map((item) => (
                    <p key={item.id} className="notice notice-warning">
                      <Megaphone size={20} aria-hidden="true" className="mt-0.5 shrink-0" />
                      <span><strong className="block">{item.title}</strong>{item.message}</span>
                    </p>
                  ))}
                  {trips.length > 0 ? (
                    <div>
                      <h2 className="title-3 mb-3">{formatDayLong(date)}</h2>
                      <div className="grid gap-3" role="radiogroup" aria-label="Départ">
                        {trips.map((item) => {
                          const selected = trip && tripKey(trip) === tripKey(item);
                          const full = item.seats_remaining === 0;
                          return (
                            <button
                              key={tripKey(item)}
                              type="button"
                              role="radio"
                              aria-checked={Boolean(selected)}
                              disabled={full}
                              onClick={() => setTrip(item)}
                              data-testid={`trip-${item.departure}-${item.arrival}`.replace(/\s/g, '-').toLowerCase()}
                              className={`flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-2xl border-2 p-5 text-left transition-colors ${full ? 'cursor-not-allowed border-border bg-muted text-muted-foreground' : selected ? 'border-primary bg-card' : 'border-border bg-card hover:border-input'}`}
                            >
                              <span>
                                <span className="flex items-center gap-2 text-lg font-bold">{item.departure} <ArrowRight size={18} aria-label="vers" /> {item.arrival}</span>
                                <span className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground"><Clock size={15} aria-hidden="true" /> Départ à {item.departure_time}{item.arrival_time && `, arrivée à ${item.arrival_time}`}</span>
                                <TripSeats trip={item} />
                              </span>
                              <span className="amount text-lg">{formatPrice(item.price)}<span className="block text-xs sm:text-right font-medium text-muted-foreground">par {isFerry ? 'adulte' : 'personne'}</span></span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <EmptyState icon={CalendarX2} title="Aucun départ à ces dates">
                      {selectedDay?.message || 'Choisissez une autre date ou une autre destination.'}
                    </EmptyState>
                  )}
                  {trip?.international && (
                    <p className="notice notice-warning" data-testid="border-notice">
                      <Globe size={20} aria-hidden="true" className="mt-0.5 shrink-0" />
                      <span><strong className="block">Passage de la frontière éthiopienne</strong>Voyagez avec votre passeport et, si votre situation l'exige, un visa. Aller simple uniquement.</span>
                    </p>
                  )}
                  <button type="button" disabled={!trip} onClick={() => goTo(1)} className="btn btn-primary w-full sm:w-auto" data-testid="to-travellers">
                    Continuer vers les voyageurs <ArrowRight size={18} aria-hidden="true" />
                  </button>
                </>
              )}
            </section>
          )}

          {step === 1 && (
            <section className="space-y-5" aria-label="Voyageurs">
              {passengers.map((passenger, index) => (
                <fieldset key={index} className="surface p-5">
                  <legend className="sr-only">Voyageur {index + 1}</legend>
                  <div className="mb-4 flex min-h-[44px] items-center justify-between">
                    <h2 className="title-3">Voyageur {index + 1}</h2>
                    {passengers.length > 1 && (
                      <button type="button" className="flex h-11 w-11 items-center justify-center rounded-xl text-destructive hover:bg-destructive/10" aria-label={`Retirer le voyageur ${index + 1}`} onClick={() => setPassengers((list) => list.filter((_, i) => i !== index))}>
                        <Trash2 size={18} />
                      </button>
                    )}
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Nom complet" autoComplete={index === 0 ? 'name' : 'off'} value={passenger.full_name} onChange={(e) => setPassenger(index, 'full_name', e.target.value)} error={errors[`p${index}.full_name`]} data-testid={`passenger-${index}-name`} />
                    <Field label="N° CNI ou passeport" autoComplete="off" value={passenger.passport_or_cni} onChange={(e) => setPassenger(index, 'passport_or_cni', e.target.value)} error={errors[`p${index}.passport_or_cni`]} hint={index === 0 ? 'Vérifié à l’embarquement.' : undefined} data-testid={`passenger-${index}-id`} />
                    <Field label={index === 0 ? 'Téléphone' : 'Téléphone (facultatif)'} type="tel" inputMode="tel" autoComplete={index === 0 ? 'tel' : 'off'} placeholder="77 XX XX XX" value={passenger.phone} onChange={(e) => setPassenger(index, 'phone', e.target.value)} error={errors[`p${index}.phone`]} data-testid={`passenger-${index}-phone`} />
                    {isFerry && childFreeAge > 0 && (
                      <Field label="Âge (facultatif)" type="number" inputMode="numeric" min="0" max="120" value={passenger.age} onChange={(e) => setPassenger(index, 'age', e.target.value)} error={errors[`p${index}.age`]} hint={isFree(passenger) ? 'Traversée gratuite.' : `Gratuit avant ${childFreeAge} ans.`} data-testid={`passenger-${index}-age`} />
                    )}
                  </div>
                </fieldset>
              ))}
              <button type="button" className="btn btn-secondary w-full sm:w-auto" disabled={passengers.length >= maxPassengers} onClick={() => setPassengers((list) => [...list, emptyPassenger()])} data-testid="add-passenger">
                <Plus size={18} aria-hidden="true" /> Ajouter un voyageur
              </button>

              {isFerry && vehicleTypes.length > 0 && (
                <div className="space-y-4">
                  {vehicles.map((vehicle, index) => (
                    <fieldset key={index} className="surface p-5">
                      <legend className="sr-only">Véhicule {index + 1}</legend>
                      <div className="mb-4 flex items-center justify-between">
                        <h2 className="title-3 flex items-center gap-2"><Car size={20} aria-hidden="true" /> Véhicule {index + 1}</h2>
                        <button type="button" className="flex h-11 w-11 items-center justify-center rounded-xl text-destructive hover:bg-destructive/10" aria-label={`Retirer le véhicule ${index + 1}`} onClick={() => setVehicles((list) => list.filter((_, i) => i !== index))}>
                          <Trash2 size={18} />
                        </button>
                      </div>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div>
                          <label className="field-label" htmlFor={`vehicle-${index}`}>Type de véhicule</label>
                          <select id={`vehicle-${index}`} className="field" value={vehicle.vehicle_type} onChange={(e) => setVehicle(index, 'vehicle_type', e.target.value)} aria-invalid={errors[`v${index}.vehicle_type`] ? 'true' : undefined} data-testid={`vehicle-${index}-type`}>
                            <option value="">Choisir</option>
                            {vehicleTypes.map((type) => <option key={type.type} value={type.type}>{type.name || type.type}, {formatPrice(type.price)}</option>)}
                          </select>
                          {errors[`v${index}.vehicle_type`] && <p className="field-error">{errors[`v${index}.vehicle_type`]}</p>}
                        </div>
                        <Field label="Immatriculation" autoComplete="off" autoCapitalize="characters" value={vehicle.plate_number} onChange={(e) => setVehicle(index, 'plate_number', e.target.value)} error={errors[`v${index}.plate_number`]} data-testid={`vehicle-${index}-plate`} />
                      </div>
                    </fieldset>
                  ))}
                  <button type="button" className="btn btn-secondary w-full sm:w-auto" disabled={vehiclesLeft !== null && vehicles.length >= vehiclesLeft} onClick={() => setVehicles((list) => [...list, { vehicle_type: '', plate_number: '', passenger_names: [] }])} data-testid="add-vehicle">
                    <Car size={18} aria-hidden="true" /> Ajouter un véhicule
                  </button>
                </div>
              )}

              {isFerry && vehicleTypes.length > 0 && vehiclesLeft === 0 && <p className="text-sm text-muted-foreground">Il n'y a plus de place pour un véhicule sur cette traversée.</p>}
              {tooMany && (
                <p className="notice notice-danger" role="alert" data-testid="too-many">
                  Il reste {plural(maxPassengers, 'place')} passager{vehiclesLeft !== null && ` et ${plural(vehiclesLeft, 'place')} véhicule`} sur ce départ. Réduisez votre réservation ou choisissez une autre date.
                </p>
              )}
              <div className="lg:hidden">{summary}</div>
              <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-between">
                <button type="button" onClick={() => goTo(0)} className="btn btn-secondary"><ArrowLeft size={18} aria-hidden="true" /> Trajet</button>
                <button type="button" onClick={toPayment} className="btn btn-primary" data-testid="to-payment">Vérifier et payer <ArrowRight size={18} aria-hidden="true" /></button>
              </div>
            </section>
          )}

          {step === 2 && (
            <section className="space-y-6" aria-label="Vérification et paiement">
              <div className="surface p-5">
                <div className="flex items-center justify-between gap-4">
                  <h2 className="title-3">Voyageurs</h2>
                  <button type="button" onClick={() => goTo(1)} className="link min-h-[44px] text-sm">Modifier</button>
                </div>
                <ul className="mt-2 divide-y divide-border">
                  {passengers.map((passenger, index) => (
                    <li key={index} className="flex justify-between gap-4 py-2.5">
                      <span className="font-semibold">{passenger.full_name}</span>
                      <span className="text-sm text-muted-foreground">{passenger.passport_or_cni}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="lg:hidden">{summary}</div>
              <PromoField applied={promo?.code} onApply={applyPromo} onClear={() => setPromo(null)} />
              <div>
                <h2 className="title-3 mb-3">Paiement</h2>
                <PaymentFields config={payment} amount={total} payerPhone={payerPhone} onPayerPhone={(value) => { setPayerPhone(value); setErrors({}); }} error={errors.payer} />
              </div>
              {failure && <p className="notice notice-danger" role="alert" data-testid="booking-error">{failure}</p>}
              {uncertain ? <PaymentUncertain message={uncertain.message} onRetry={() => setUncertain(null)} /> : (
              <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
                <button type="button" onClick={() => goTo(1)} className="btn btn-secondary"><ArrowLeft size={18} aria-hidden="true" /> Voyageurs</button>
                <button type="button" onClick={book} disabled={busy || (total > 0 && ['loading', 'unavailable'].includes(payment.status))} className="btn btn-primary" data-testid="confirm-booking">
                  {total > 0 ? `Payer ${formatPrice(total)}` : 'Confirmer la réservation'}
                </button>
              </div>
              )}
              <p className="text-sm leading-6 text-muted-foreground">
                En payant, vous acceptez les <Link to="/legal/cgv" className="link">conditions de vente</Link> et la <Link to="/legal/refund" className="link">politique de remboursement</Link>.
              </p>
            </section>
          )}
        </div>

        <aside className="hidden space-y-6 lg:sticky lg:top-24 lg:block">
          {summary || <div className="surface p-5 text-muted-foreground">Choisissez un départ : le prix total s'affichera ici.</div>}
        </aside>
      </div>
      {/* The train may be off sale: its travel advice waits until we know. */}
      {(isFerry || calendar === 'ready') && children}
    </div>
  );
};

export default TransportBooking;
