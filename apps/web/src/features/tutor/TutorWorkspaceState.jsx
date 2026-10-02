import { createContext, useContext, useState } from 'react';
import useDemoStorage from '../../hooks/useDemoStorage.js';
import { initialRequests } from '../../data/tutorDashboard.js';
import { dashboardRequests } from '../../data/tutorDashboardReference.js';
import { acceptanceResult, seedLessons, proposedLessons, weekDates, localDateKey, timetableSlots, cellKey, lessonAt } from '../../data/tutorSchedule.js';

const Context = createContext(null);
function read(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch { return fallback; } }
function initialState() {
  const originals = read('tnm.tutorRequests', initialRequests);
  const references = read('tnm.tutor.referenceRequests.v1', dashboardRequests);
  const requests = [...initialRequests.map((item) => ({ ...item, status: originals.find((old) => old.id === item.id)?.status || item.status })), ...dashboardRequests.map((item) => ({ ...item, status: references.find((old) => old.id === item.id)?.status || item.status }))];
  const dates = weekDates();
  const lessons = seedLessons(dates);
  requests.filter((request) => request.status === 'accepted').forEach((request) => {
    proposedLessons(request, dates).forEach((lesson) => { if (!lessons.some((item) => item.date === lesson.date && item.start < lesson.end && item.end > lesson.start)) lessons.push(lesson); });
  });
  // Carry previously saved day-part selections into the current week's 45m grid.
  const checks = read('tnm.tutor.scheduleChecks.v1', []);
  const periods = { morning: [420, 720], afternoon: [720, 1020], evening: [1020, 1320] };
  const availability = checks.flatMap((key) => {
    const [period, day] = key.split('-');
    const range = periods[period]; const date = dates[Number(day)];
    if (!range || !date) return [];
    const dateKey = localDateKey(date);
    return timetableSlots.filter((slot) => slot.start >= range[0] && slot.end <= range[1] && !lessonAt(lessons, dateKey, slot)).map((slot) => cellKey(dateKey, slot.index));
  });
  return { requests, lessons, availability };
}
export function TutorWorkspaceProvider({ children }) {
  const [seed] = useState(initialState);
  const [state, setState] = useDemoStorage('tnm.tutor.workspace.v2', seed);
  const decide = (id, status) => {
    if (status === 'accepted') {
      const result = acceptanceResult(state, id);
      if (result.error) return result.error;
      setState(result.state);
      return '';
    }
    setState((current) => ({ ...current, requests: current.requests.map((request) => request.id === id && request.status === 'pending' ? { ...request, status } : request) }));
    return '';
  };
  const saveAvailability = (changes) => setState((current) => {
    const availability = new Set(current.availability);
    Object.entries(changes).forEach(([key, selected]) => { if (selected) availability.add(key); else availability.delete(key); });
    const cleaned = [...availability].filter((key) => { const [date,index] = key.split(':'); const slot = timetableSlots[Number(index)]; return slot && !lessonAt(current.lessons, date, slot); });
    return { ...current, availability: cleaned };
  });
  const completeLesson = (id) => setState((current) => ({ ...current, lessons: current.lessons.map((lesson) => lesson.id === id ? { ...lesson, status: 'completed' } : lesson) }));
  return <Context.Provider value={{ ...state, decide, saveAvailability, completeLesson }}>{children}</Context.Provider>;
}
export default function useTutorWorkspace() { const value = useContext(Context); if (!value) throw new Error('Tutor workspace provider missing'); return value; }
