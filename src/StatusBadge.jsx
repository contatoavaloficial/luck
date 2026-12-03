import { STATUS } from "./orders.js";

/** Situação de um pedido: pendente, aprovado, alteração solicitada ou cancelado. */
export default function StatusBadge({ status }) {
  const info = STATUS[status] || STATUS.pending;
  return (
    <span className={`badge badge-${status}`}>
      <i className={`fa-solid ${info.icon}`} aria-hidden="true" />
      {info.label}
    </span>
  );
}
