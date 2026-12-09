import { FormEvent, useEffect, useState } from "react";
import {
  apiFetch,
  Appointment,
  Patient,
  PatientDashboardData,
} from "./api";
import {
  Activity,
  CalendarDays,
  Check,
  Download,
  FileText,
  HeartPulse,
  LogOut,
  Mail,
  NotebookPen,
  Pill,
  ShieldCheck,
  Stethoscope,
  UserRound,
} from "lucide-react";

type Props = {
  currentUser: Patient;
  token: string;
  onLogout: () => void;
  initialNotice?: string;
};

type Tab =
  | "overview"
  | "appointments"
  | "prescriptions"
  | "visit-notes"
  | "records"
  | "notifications";

function PatientDashboard({ currentUser, token, onLogout, initialNotice = "" }: Props) {
  const [tab, setTab] = useState<Tab>("overview");
  const [data, setData] = useState<PatientDashboardData | null>(null);
  const [notice, setNotice] = useState(initialNotice);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    apiFetch<PatientDashboardData>("/patient/dashboard", {}, token)
      .then((result) => {
        if (active) setData(result);
      })
      .catch((error) => {
        if (active) setNotice(error instanceof Error ? error.message : "Unable to load dashboard.");
      });
    return () => {
      active = false;
    };
  }, [token]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(""), 4500);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  const reload = async () => {
    const result = await apiFetch<PatientDashboardData>("/patient/dashboard", {}, token);
    setData(result);
  };

  const createAppointment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    const form = event.currentTarget;
    const formData = new FormData(form);
    try {
      await apiFetch("/appointments", {
        method: "POST",
        body: JSON.stringify({
          department: formData.get("department"),
          appointmentDate: formData.get("appointmentDate"),
        }),
      }, token);
      setNotice("Appointment request received.");
      form.reset();
      await reload();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to book appointment.");
    } finally {
      setBusy(false);
    }
  };

  const changeAppointment = async (
    appointment: Appointment,
    status: "cancelled" | "rescheduled",
    appointmentDate = "",
  ) => {
    setBusy(true);
    try {
      await apiFetch(`/appointments/${appointment.id}`, {
        method: "PATCH",
        body: JSON.stringify(
          status === "cancelled"
            ? { status: "cancelled" }
            : { appointmentDate },
        ),
      }, token);
      setNotice(status === "cancelled" ? "Appointment cancelled." : "Appointment rescheduled.");
      await reload();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to update appointment.");
    } finally {
      setBusy(false);
    }
  };

  const reschedule = async (event: FormEvent<HTMLFormElement>, appointment: Appointment) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    await changeAppointment(
      appointment,
      "rescheduled",
      String(formData.get("appointmentDate") || ""),
    );
  };

  const downloadRecord = async (recordId: number) => {
    try {
      const response = await fetch(`/api/medical-records/${recordId}/file`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error("This report does not have a downloadable file.");
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `medical-record-${recordId}`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to download report.");
    }
  };

  const navItems: Array<{ id: Tab; label: string; icon: typeof Activity }> = [
    { id: "overview", label: "Overview", icon: Activity },
    { id: "appointments", label: "Appointments", icon: CalendarDays },
    { id: "prescriptions", label: "Prescriptions", icon: Pill },
    { id: "visit-notes", label: "Visit notes", icon: NotebookPen },
    { id: "records", label: "Medical records", icon: FileText },
    { id: "notifications", label: "Notifications", icon: Mail },
  ];

  if (!data) {
    return (
      <div className="dashboard-loading">
        <HeartPulse />
        <p>Loading your health dashboard…</p>
      </div>
    );
  }

  const upcoming = data.appointments.filter(
    (item) => item.status !== "cancelled" && item.status !== "completed",
  )[0];

  return (
    <div className="patient-shell">
      <aside className="patient-sidebar">
        <div className="patient-brand"><HeartPulse /> E-Hospital</div>
        <div className="patient-profile">
          <span>{currentUser.fullName.slice(0, 1)}</span>
          <div><strong>{currentUser.fullName}</strong><small>Patient portal</small></div>
        </div>
        <nav>
          {navItems.map(({ id, label, icon: Icon }) => (
            <button className={tab === id ? "active" : ""} onClick={() => setTab(id)} key={id}>
              <Icon /> {label}
            </button>
          ))}
        </nav>
        <button className="patient-logout" onClick={onLogout}><LogOut /> Log out</button>
      </aside>

      <main className="patient-main">
        <header className="patient-header">
          <div>
            <small>PERSONAL HEALTH PORTAL</small>
            <h1>{navItems.find((item) => item.id === tab)?.label}</h1>
          </div>
          <span className={data.profile.emailVerified ? "verified" : "unverified"}>
            <ShieldCheck /> {data.profile.emailVerified ? "Verified account" : "Verify email"}
          </span>
        </header>

        {tab === "overview" && (
          <>
            <section className="patient-welcome">
              <div>
                <span>Welcome back</span>
                <h2>{currentUser.fullName}</h2>
                <p>Manage appointments, prescriptions and your medical records in one place.</p>
              </div>
              <UserRound />
            </section>
            <div className="patient-stat-grid">
              <article><CalendarDays /><span><small>Appointments</small><strong>{data.appointments.length}</strong></span></article>
              <article><Pill /><span><small>Prescriptions</small><strong>{data.prescriptions.length}</strong></span></article>
              <article><FileText /><span><small>Medical records</small><strong>{data.records.length}</strong></span></article>
            </div>
            <div className="patient-overview-grid">
              <section className="patient-panel">
                <h2>Upcoming appointment</h2>
                {upcoming ? (
                  <div className="upcoming-card">
                    <Stethoscope />
                    <div>
                      <strong>{upcoming.department}</strong>
                      <small>{new Date(`${upcoming.appointmentDate}T00:00:00`).toLocaleDateString("en-IN")}</small>
                      <span className={`status-pill ${upcoming.status}`}>{upcoming.status}</span>
                    </div>
                  </div>
                ) : <p>No upcoming appointment.</p>}
              </section>
              <section className="patient-panel">
                <h2>Latest prescription</h2>
                {data.prescriptions[0] ? (
                  <div className="latest-prescription">
                    <Pill />
                    <div><strong>{data.prescriptions[0].medication}</strong><small>{data.prescriptions[0].dosage}</small></div>
                  </div>
                ) : <p>No prescriptions yet.</p>}
              </section>
            </div>
          </>
        )}

        {tab === "appointments" && (
          <section className="patient-panel">
            <h2>Your appointments</h2>
            <form className="patient-book-form" onSubmit={createAppointment}>
              <label>Department
                <select name="department" required defaultValue="">
                  <option value="" disabled>Select department</option>
                  <option>Cardiology</option>
                  <option>Neurology</option>
                  <option>Orthopedics</option>
                  <option>General Medicine</option>
                  <option>Pediatrics</option>
                </select>
              </label>
              <label>Preferred date<input name="appointmentDate" type="date" required /></label>
              <button disabled={busy}>Book appointment</button>
            </form>
            <div className="patient-card-list">
              {data.appointments.map((appointment) => (
                <article key={appointment.id}>
                  <span className="patient-card-icon"><CalendarDays /></span>
                  <div>
                    <strong>{appointment.department}</strong>
                    <small>{new Date(`${appointment.appointmentDate}T00:00:00`).toLocaleDateString("en-IN")}</small>
                    <span className={`status-pill ${appointment.status}`}>{appointment.status}</span>
                  </div>
                  {!["completed", "cancelled"].includes(appointment.status) && (
                    <div className="appointment-actions">
                      <form onSubmit={(event) => reschedule(event, appointment)}>
                        <input name="appointmentDate" type="date" required />
                        <button disabled={busy}>Reschedule</button>
                      </form>
                      <button disabled={busy} onClick={() => changeAppointment(appointment, "cancelled")}>Cancel</button>
                    </div>
                  )}
                </article>
              ))}
              {data.appointments.length === 0 && <p>No appointments yet.</p>}
            </div>
          </section>
        )}

        {tab === "prescriptions" && (
          <section className="patient-panel">
            <h2>Prescriptions</h2>
            <div className="patient-card-list">
              {data.prescriptions.map((item) => (
                <article key={item.id}>
                  <span className="patient-card-icon"><Pill /></span>
                  <div>
                    <strong>{item.medication} · {item.dosage}</strong>
                    <p>{item.instructions || "No additional instructions."}</p>
                    <small>{item.doctorName} · {new Date(item.createdAt).toLocaleDateString("en-IN")}</small>
                  </div>
                </article>
              ))}
              {data.prescriptions.length === 0 && <p>No prescriptions yet.</p>}
            </div>
          </section>
        )}

        {tab === "visit-notes" && (
          <section className="patient-panel">
            <h2>Visit notes</h2>
            <div className="patient-card-list">
              {data.visitNotes.map((item) => (
                <article key={item.id}>
                  <span className="patient-card-icon"><NotebookPen /></span>
                  <div>
                    <strong>{item.diagnosis}</strong>
                    <p>{item.note}</p>
                    <small>
                      {item.doctorName}
                      {item.followUpDate
                        ? ` · Follow-up ${new Date(`${item.followUpDate}T00:00:00`).toLocaleDateString("en-IN")}`
                        : ""}
                    </small>
                  </div>
                </article>
              ))}
              {data.visitNotes.length === 0 && <p>No visit notes yet.</p>}
            </div>
          </section>
        )}

        {tab === "records" && (
          <section className="patient-panel">
            <h2>Medical records</h2>
            <div className="patient-card-list">
              {data.records.map((record) => (
                <article key={record.id}>
                  <span className="patient-card-icon"><FileText /></span>
                  <div>
                    <strong>{record.title}</strong>
                    <p>{record.summary || "No summary available."}</p>
                    <small>{record.recordType} · {record.doctor} · {record.recordDate}</small>
                  </div>
                  {record.fileName && (
                    <button className="download-button" onClick={() => downloadRecord(record.id)}>
                      <Download /> Download
                    </button>
                  )}
                </article>
              ))}
              {data.records.length === 0 && <p>No medical records yet.</p>}
            </div>
          </section>
        )}

        {tab === "notifications" && (
          <section className="patient-panel">
            <h2>Notifications</h2>
            <div className="patient-card-list">
              {data.notifications.map((item) => (
                <article key={item.id}>
                  <span className="patient-card-icon"><Mail /></span>
                  <div>
                    <strong>{item.subject}</strong>
                    <p>{item.message}</p>
                    <small>{item.status} · {new Date(item.createdAt).toLocaleString("en-IN")}</small>
                  </div>
                </article>
              ))}
              {data.notifications.length === 0 && <p>No notifications yet.</p>}
            </div>
          </section>
        )}

        {notice && <div className="patient-toast"><Check /> {notice}</div>}
      </main>
    </div>
  );
}

export default PatientDashboard;
