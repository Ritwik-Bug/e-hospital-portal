import { FormEvent, useEffect, useState } from "react";
import {
  apiFetch,
  apiUpload,
  AdminAppointment,
  AdminOverview,
  AdminQueueEntry,
  AnalyticsData,
  DoctorSchedule,
  Notification,
  Patient,
  Prescription,
  VisitNote,
} from "./api";
import {
  Activity,
  BarChart3,
  CalendarDays,
  Check,
  ClipboardList,
  FilePlus2,
  HeartPulse,
  LogOut,
  Mail,
  NotebookPen,
  Pill,
  Stethoscope,
  Users,
} from "lucide-react";

type Props = {
  currentUser: Patient;
  token: string;
  onLogout: () => void;
};

type Tab =
  | "overview"
  | "appointments"
  | "queue"
  | "records"
  | "schedules"
  | "visit-notes"
  | "prescriptions"
  | "analytics"
  | "notifications";

function AdminDashboard({ currentUser, token, onLogout }: Props) {
  const [tab, setTab] = useState<Tab>("overview");
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [appointments, setAppointments] = useState<AdminAppointment[]>([]);
  const [queue, setQueue] = useState<AdminQueueEntry[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [schedules, setSchedules] = useState<DoctorSchedule[]>([]);
  const [visitNotes, setVisitNotes] = useState<VisitNote[]>([]);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const [
          overviewResponse,
          appointmentResponse,
          queueResponse,
          notificationResponse,
          scheduleResponse,
          visitNoteResponse,
          prescriptionResponse,
          analyticsResponse,
        ] =
          await Promise.all([
            apiFetch<{ patients: number; appointments: number; activeQueue: number; records: number; recentAudit: AdminOverview["recentAudit"] }>(
              "/admin/overview",
              {},
              token,
            ),
            apiFetch<{ appointments: AdminAppointment[] }>("/admin/appointments", {}, token),
            apiFetch<{ entries: AdminQueueEntry[] }>("/admin/queue", {}, token),
            apiFetch<{ notifications: Notification[] }>("/notifications", {}, token),
            apiFetch<{ schedules: DoctorSchedule[] }>("/admin/schedules", {}, token),
            apiFetch<{ notes: VisitNote[] }>("/admin/visit-notes", {}, token),
            apiFetch<{ prescriptions: Prescription[] }>("/admin/prescriptions", {}, token),
            apiFetch<AnalyticsData>("/admin/analytics", {}, token),
          ]);
        if (active) {
          setOverview(overviewResponse);
          setAppointments(appointmentResponse.appointments);
          setQueue(queueResponse.entries);
          setNotifications(notificationResponse.notifications);
          setSchedules(scheduleResponse.schedules);
          setVisitNotes(visitNoteResponse.notes);
          setPrescriptions(prescriptionResponse.prescriptions);
          setAnalytics(analyticsResponse);
        }
      } catch (error) {
        if (active) setNotice(error instanceof Error ? error.message : "Unable to load dashboard.");
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [token]);

  const updateAppointment = async (id: number, status: string) => {
    setBusy(true);
    try {
      await apiFetch(`/admin/appointments/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      }, token);
      setAppointments((items) =>
        items.map((item) => item.id === id ? { ...item, status } : item),
      );
      setNotice(`Appointment marked ${status}.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to update appointment.");
    } finally {
      setBusy(false);
    }
  };

  const updateQueue = async (id: number, status: string, waitMinutes: number) => {
    setBusy(true);
    try {
      await apiFetch(`/admin/queue/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status, waitMinutes }),
      }, token);
      setQueue((items) =>
        items.map((item) => item.id === id ? { ...item, status, waitMinutes } : item),
      );
      setNotice("Queue entry updated.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to update queue.");
    } finally {
      setBusy(false);
    }
  };

  const createRecord = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    const form = event.currentTarget;
    const formData = new FormData(form);
    try {
      const result = await apiFetch<{ recordId: number }>("/admin/medical-records", {
        method: "POST",
        body: JSON.stringify({
          patientEmail: formData.get("patientEmail"),
          title: formData.get("title"),
          recordType: formData.get("recordType"),
          recordDate: formData.get("recordDate"),
          doctor: formData.get("doctor"),
          summary: formData.get("summary"),
        }),
      }, token);
      const file = formData.get("file");
      if (file instanceof File && file.size > 0) {
        const uploadData = new FormData();
        uploadData.set("file", file);
        await apiUpload(`/medical-records/${result.recordId}/file`, uploadData, token);
      }
      setNotice("Medical record created.");
      form.reset();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to create record.");
    } finally {
      setBusy(false);
    }
  };

  const createSchedule = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    const form = event.currentTarget;
    const formData = new FormData(form);
    try {
      await apiFetch("/admin/schedules", {
        method: "POST",
        body: JSON.stringify({
          department: formData.get("department"),
          scheduleDate: formData.get("scheduleDate"),
          startTime: formData.get("startTime"),
          endTime: formData.get("endTime"),
          ...(currentUser.role === "admin" ? { doctorEmail: formData.get("doctorEmail") } : {}),
        }),
      }, token);
      setNotice("Doctor schedule created.");
      form.reset();
      const scheduleResponse = await apiFetch<{ schedules: DoctorSchedule[] }>(
        "/admin/schedules",
        {},
        token,
      );
      setSchedules(scheduleResponse.schedules);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to create schedule.");
    } finally {
      setBusy(false);
    }
  };

  const createVisitNote = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    const form = event.currentTarget;
    const formData = new FormData(form);
    try {
      await apiFetch("/admin/visit-notes", {
        method: "POST",
        body: JSON.stringify({
          patientEmail: formData.get("patientEmail"),
          appointmentId: formData.get("appointmentId") || undefined,
          diagnosis: formData.get("diagnosis"),
          note: formData.get("note"),
          followUpDate: formData.get("followUpDate") || undefined,
          ...(currentUser.role === "admin" ? { doctorEmail: formData.get("doctorEmail") } : {}),
        }),
      }, token);
      setNotice("Visit note created.");
      form.reset();
      const noteResponse = await apiFetch<{ notes: VisitNote[] }>("/admin/visit-notes", {}, token);
      setVisitNotes(noteResponse.notes);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to create visit note.");
    } finally {
      setBusy(false);
    }
  };

  const updateSchedule = async (id: number, status: string) => {
    setBusy(true);
    try {
      await apiFetch(`/admin/schedules/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      }, token);
      setSchedules((items) =>
        items.map((item) => item.id === id ? { ...item, status } : item),
      );
      setNotice("Schedule updated.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to update schedule.");
    } finally {
      setBusy(false);
    }
  };

  const createPrescription = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    const form = event.currentTarget;
    const formData = new FormData(form);
    try {
      await apiFetch("/admin/prescriptions", {
        method: "POST",
        body: JSON.stringify({
          patientEmail: formData.get("patientEmail"),
          medication: formData.get("medication"),
          dosage: formData.get("dosage"),
          instructions: formData.get("instructions"),
          ...(currentUser.role === "admin" ? { doctorEmail: formData.get("doctorEmail") } : {}),
        }),
      }, token);
      setNotice("Prescription created.");
      form.reset();
      const prescriptionResponse = await apiFetch<{ prescriptions: Prescription[] }>(
        "/admin/prescriptions",
        {},
        token,
      );
      setPrescriptions(prescriptionResponse.prescriptions);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to create prescription.");
    } finally {
      setBusy(false);
    }
  };

  const navItems: Array<{ id: Tab; label: string; icon: typeof Activity }> = [
    { id: "overview", label: "Overview", icon: Activity },
    { id: "appointments", label: "Appointments", icon: CalendarDays },
    { id: "queue", label: "Queue", icon: ClipboardList },
    { id: "records", label: "Medical records", icon: FilePlus2 },
    { id: "schedules", label: "Doctor schedule", icon: Stethoscope },
    { id: "visit-notes", label: "Visit notes", icon: NotebookPen },
    { id: "prescriptions", label: "Prescriptions", icon: Pill },
    { id: "analytics", label: "Analytics", icon: BarChart3 },
    { id: "notifications", label: "Notifications", icon: Mail },
  ];

  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <div className="admin-brand"><HeartPulse /> E-Hospital</div>
        <nav>
          {navItems.map(({ id, label, icon: Icon }) => (
            <button className={tab === id ? "active" : ""} onClick={() => setTab(id)} key={id}>
              <Icon /> {label}
            </button>
          ))}
        </nav>
        <div className="admin-user">
          <span>{currentUser.fullName.slice(0, 1)}</span>
          <div><strong>{currentUser.fullName}</strong><small>{currentUser.role}</small></div>
          <button onClick={onLogout} aria-label="Log out"><LogOut /></button>
        </div>
      </aside>

      <main className="admin-main">
        <header className="admin-header">
          <div>
            <small>HOSPITAL MANAGEMENT</small>
            <h1>{navItems.find((item) => item.id === tab)?.label}</h1>
          </div>
          <span className="admin-live"><i /> Live system</span>
        </header>

        {tab === "overview" && overview && (
          <>
            <div className="stat-grid">
              <article><span><Users /></span><div><small>Patients</small><strong>{overview.patients}</strong></div></article>
              <article><span><CalendarDays /></span><div><small>Appointments</small><strong>{overview.appointments}</strong></div></article>
              <article><span><ClipboardList /></span><div><small>Active queue</small><strong>{overview.activeQueue}</strong></div></article>
              <article><span><FilePlus2 /></span><div><small>Medical records</small><strong>{overview.records}</strong></div></article>
            </div>
            <section className="admin-panel">
              <h2>Recent system activity</h2>
              <div className="audit-list">
                {overview.recentAudit.map((item) => (
                  <div key={item.id}>
                    <span><Check /></span>
                    <div><strong>{item.action.replaceAll("-", " ")}</strong><small>{item.details || item.entityType || "System action"}</small></div>
                    <time>{new Date(item.createdAt).toLocaleString("en-IN")}</time>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}

        {tab === "appointments" && (
          <section className="admin-panel">
            <h2>Appointment requests</h2>
            <div className="admin-table">
              <div className="table-row table-head"><span>Patient</span><span>Department</span><span>Date</span><span>Status</span><span>Actions</span></div>
              {appointments.map((item) => (
                <div className="table-row" key={item.id}>
                  <span><strong>{item.patientName}</strong><small>{item.patientEmail}</small></span>
                  <span>{item.department}</span>
                  <span>{new Date(`${item.appointmentDate}T00:00:00`).toLocaleDateString("en-IN")}</span>
                  <span className={`status-pill ${item.status}`}>{item.status}</span>
                  <span className="table-actions">
                    <button disabled={busy} onClick={() => updateAppointment(item.id, "confirmed")}>Confirm</button>
                    <button disabled={busy} onClick={() => updateAppointment(item.id, "completed")}>Complete</button>
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}

        {tab === "queue" && (
          <section className="admin-panel">
            <h2>Patient queue control</h2>
            <div className="queue-admin-grid">
              {queue.map((item) => (
                <article key={item.id}>
                  <span className="queue-token">{item.token}</span>
                  <div><strong>{item.patientName}</strong><small>{item.department}</small></div>
                  <label>Wait (min)<input type="number" min="0" value={item.waitMinutes} onChange={(event) =>
                    setQueue((items) => items.map((entry) => entry.id === item.id
                      ? { ...entry, waitMinutes: Number(event.target.value) }
                      : entry))
                  } /></label>
                  <select value={item.status} onChange={(event) =>
                    setQueue((items) => items.map((entry) => entry.id === item.id
                      ? { ...entry, status: event.target.value }
                      : entry))
                  }>
                    <option>Waiting</option><option>Next</option><option>Now</option><option>Completed</option>
                  </select>
                  <button disabled={busy} onClick={() => updateQueue(item.id, item.status, item.waitMinutes)}>Save</button>
                </article>
              ))}
            </div>
          </section>
        )}

        {tab === "records" && (
          <section className="admin-panel record-form-panel">
            <h2>Create medical record</h2>
            <form onSubmit={createRecord}>
              <label>Patient email<input name="patientEmail" type="email" required /></label>
              <label>Record title<input name="title" required /></label>
              <label>Record type<select name="recordType"><option>report</option><option>prescription</option><option>visit-summary</option></select></label>
              <label>Record date<input name="recordDate" type="date" required /></label>
              <label>Doctor<input name="doctor" required /></label>
              <label>Attach report (PDF/JPG/PNG)<input name="file" type="file" accept=".pdf,.jpg,.jpeg,.png" /></label>
              <label className="wide">Summary<textarea name="summary" rows={4} /></label>
              <button className="primary-button" disabled={busy}>Create record</button>
            </form>
          </section>
        )}

        {tab === "schedules" && (
          <>
            <section className="admin-panel clinical-form">
              <h2>Create doctor schedule</h2>
              <form onSubmit={createSchedule}>
                {currentUser.role === "admin" && (
                  <label>Doctor email<input name="doctorEmail" type="email" required /></label>
                )}
                <label>Department<input name="department" required /></label>
                <label>Date<input name="scheduleDate" type="date" required /></label>
                <label>Start time<input name="startTime" type="time" required /></label>
                <label>End time<input name="endTime" type="time" required /></label>
                <button className="primary-button" disabled={busy}>Create schedule</button>
              </form>
            </section>
            <section className="admin-panel clinical-list">
              <h2>Scheduled sessions</h2>
              {schedules.map((item) => (
                <article key={item.id}>
                  <span><Stethoscope /></span>
                  <div>
                    <strong>{item.doctorName} · {item.department}</strong>
                    <small>{new Date(`${item.scheduleDate}T00:00:00`).toLocaleDateString("en-IN")} · {item.startTime}–{item.endTime}</small>
                  </div>
                  <select value={item.status} onChange={(event) => updateSchedule(item.id, event.target.value)} disabled={busy}>
                    <option>available</option><option>unavailable</option><option>completed</option>
                  </select>
                </article>
              ))}
              {schedules.length === 0 && <p>No schedules yet.</p>}
            </section>
          </>
        )}

        {tab === "visit-notes" && (
          <>
            <section className="admin-panel clinical-form">
              <h2>Add visit note</h2>
              <form onSubmit={createVisitNote}>
                {currentUser.role === "admin" && (
                  <label>Doctor email<input name="doctorEmail" type="email" required /></label>
                )}
                <label>Patient email<input name="patientEmail" type="email" required /></label>
                <label>Appointment ID (optional)<input name="appointmentId" type="number" min="1" /></label>
                <label>Diagnosis<input name="diagnosis" required /></label>
                <label>Follow-up date<input name="followUpDate" type="date" /></label>
                <label className="wide">Clinical note<textarea name="note" rows={4} required /></label>
                <button className="primary-button" disabled={busy}>Save visit note</button>
              </form>
            </section>
            <section className="admin-panel clinical-list">
              <h2>Clinical visit notes</h2>
              {visitNotes.map((item) => (
                <article key={item.id}>
                  <span><NotebookPen /></span>
                  <div>
                    <strong>{item.patientName} · {item.diagnosis}</strong>
                    <p>{item.note}</p>
                    <small>{item.doctorName} · {new Date(item.createdAt).toLocaleString("en-IN")}</small>
                  </div>
                </article>
              ))}
              {visitNotes.length === 0 && <p>No visit notes yet.</p>}
            </section>
          </>
        )}

        {tab === "prescriptions" && (
          <>
            <section className="admin-panel clinical-form">
              <h2>Create prescription</h2>
              <form onSubmit={createPrescription}>
                {currentUser.role === "admin" && (
                  <label>Doctor email<input name="doctorEmail" type="email" required /></label>
                )}

                <label>Patient email<input name="patientEmail" type="email" required /></label>
                <label>Medication<input name="medication" required /></label>
                <label>Dosage<input name="dosage" required /></label>
                <label className="wide">Instructions<textarea name="instructions" rows={3} /></label>
                <button className="primary-button" disabled={busy}>Create prescription</button>
              </form>
            </section>
            <section className="admin-panel clinical-list">
              <h2>Prescriptions</h2>
              {prescriptions.map((item) => (
                <article key={item.id}>
                  <span><Pill /></span>
                  <div>
                    <strong>{item.medication} · {item.dosage}</strong>
                    <p>{item.instructions || "No additional instructions."}</p>
                    <small>{item.patientName} · {item.doctorName} · {item.status}</small>
                  </div>
                </article>
              ))}
              {prescriptions.length === 0 && <p>No prescriptions yet.</p>}
            </section>
          </>
        )}

        {tab === "analytics" && analytics && (
          <>
            <div className="analytics-grid">
              <section className="admin-panel">
                <h2>Appointments by status</h2>
                <div className="analytics-bars">
                  {analytics.appointmentsByStatus.map((item) => (
                    <div key={item.status}>
                      <span><strong>{item.status}</strong><small>{item.count}</small></span>
                      <i style={{ width: `${Math.max(8, item.count * 12)}%` }} />
                    </div>
                  ))}
                </div>
              </section>
              <section className="admin-panel">
                <h2>Appointments by department</h2>
                <div className="analytics-bars">
                  {analytics.appointmentsByDepartment.map((item) => (
                    <div key={item.department}>
                      <span><strong>{item.department}</strong><small>{item.count}</small></span>
                      <i style={{ width: `${Math.max(8, item.count * 12)}%` }} />
                    </div>
                  ))}
                </div>
              </section>
            </div>
            <div className="analytics-summary">
              <article><span><CalendarDays /></span><div><small>Average queue wait</small><strong>{analytics.queue.averageWait ?? 0} min</strong></div></article>
              <article><span><ClipboardList /></span><div><small>Queue entries</small><strong>{analytics.queue.total}</strong></div></article>
              <article><span><Pill /></span><div><small>Prescriptions</small><strong>{analytics.clinical.prescriptions}</strong></div></article>
              <article><span><NotebookPen /></span><div><small>Visit notes</small><strong>{analytics.clinical.visitNotes}</strong></div></article>
              <article><span><FilePlus2 /></span><div><small>Medical records</small><strong>{analytics.clinical.records}</strong></div></article>
            </div>
            <section className="admin-panel">
              <h2>Appointments in the last 30 days</h2>
              <div className="analytics-timeline">
                {analytics.recentAppointments.map((item) => (
                  <div key={item.date}>
                    <span>{item.date.slice(5)}</span>
                    <i style={{ height: `${Math.max(10, item.count * 18)}px` }} />
                    <small>{item.count}</small>
                  </div>
                ))}
                {analytics.recentAppointments.length === 0 && <p>No appointment activity in this period.</p>}
              </div>
            </section>
            <section className="admin-panel">
              <h2>Patient registrations in the last 30 days</h2>
              <div className="analytics-timeline">
                {analytics.patientRegistrations.map((item) => (
                  <div key={item.date}>
                    <span>{item.date.slice(5)}</span>
                    <i style={{ height: `${Math.max(10, item.count * 18)}px` }} />
                    <small>{item.count}</small>
                  </div>
                ))}
                {analytics.patientRegistrations.length === 0 && <p>No registrations in this period.</p>}
              </div>
            </section>
          </>
        )}

        {tab === "notifications" && (
          <section className="admin-panel">
            <h2>Notification outbox</h2>
            <div className="notification-list">
              {notifications.map((item) => (
                <article key={item.id}>
                  <span><Mail /></span>
                  <div><strong>{item.subject}</strong><p>{item.message}</p><small>{item.channel} • {item.status}</small></div>
                  <time>{new Date(item.createdAt).toLocaleString("en-IN")}</time>
                </article>
              ))}
              {notifications.length === 0 && <p>No notifications yet.</p>}
            </div>
          </section>
        )}

        {notice && <div className="admin-toast"><Check /> {notice}</div>}
      </main>
    </div>
  );
}

export default AdminDashboard;
