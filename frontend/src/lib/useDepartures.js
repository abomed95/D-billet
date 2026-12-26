import { useEffect, useState } from 'react';
import axios from 'axios';
import { API_BASE, isPrerender } from './api';

/** Next departures of a line, from the live calendar. null while loading. */
export const useDepartures = (service, count = 3) => {
  const [departures, setDepartures] = useState(null);

  useEffect(() => {
    if (isPrerender) return undefined;
    let active = true;
    axios
      .get(`${API_BASE}/${service}/calendar?days=10`)
      .then(({ data }) => {
        const list = data.days
          .filter((day) => day.has_service)
          .flatMap((day) => day.trips.filter((trip) => trip.trip_type !== 'retour').map((trip) => ({ ...trip, date: day.date })));
        if (active) setDepartures(list.slice(0, count));
      })
      .catch(() => active && setDepartures([]));
    return () => {
      active = false;
    };
  }, [service, count]);

  return departures;
};
