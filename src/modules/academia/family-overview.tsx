import { demoTraining } from "../actividad/demo-training";
import { demoFee } from "../cuenta/demo-fee";
import { ClubHeader } from "../../shared/club-header";
import { formatUsd } from "../../shared/format-usd";

export function FamilyOverview() {
  return (
    <>
      <ClubHeader />
      <main className="shell dashboard">
        <section className="welcome" aria-labelledby="welcome-title">
          <h1 id="welcome-title">Hola, familia.</h1>
          <p>Consulta tu próxima actividad y el estado de tu mensualidad.</p>
          <p className="demo-note">Vista de muestra con datos ficticios</p>
        </section>
        <div className="summary-grid">
          <section className="summary-card" aria-labelledby="training-title">
            <h2 id="training-title">Próxima actividad</h2>
            <p className="summary-value">{demoTraining.day} · <time dateTime={demoTraining.time}>{demoTraining.time}</time></p>
            <p className="summary-support">{demoTraining.group} · {demoTraining.location}</p>
            <details>
              <summary className="primary-action">Ver entrenamiento</summary>
              <p className="detail-copy">Entrenamiento de {demoTraining.durationMinutes} minutos en Puembo.</p>
            </details>
          </section>
          <section className="summary-card" aria-labelledby="fee-title">
            <h2 id="fee-title">Mensualidad</h2>
            <p className="summary-value">{formatUsd(demoFee.amountInCents)}</p>
            <p className="summary-support">Comprobante {demoFee.status.toLowerCase()}</p>
            <details>
              <summary className="secondary-action">Ver mensualidad</summary>
              <p className="detail-copy">El comprobante de ejemplo está pendiente de validación.</p>
            </details>
          </section>
        </div>
      </main>
    </>
  );
}
