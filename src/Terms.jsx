import { COMPANY } from "./config.js";

/** Termos de uso: mesma lista no cadastro, no teste grátis e no rodapé da página inicial. */
export function TermsList() {
  return (
    <ol>
      <li>A assinatura dá à gráfica contratante o direito de usar a {COMPANY.name} para atender os próprios clientes.</li>
      <li>
        O acesso é pessoal e intransferível: cada pessoa da equipe usa o próprio e-mail, dentro do número de lugares do
        plano. É proibido revender, alugar, sublicenciar ou ceder o acesso a outras empresas ou pessoas.
      </li>
      <li>
        Para proteger a conta, registramos os aparelhos conectados e os acessos. Cada pessoa pode ficar conectada num número
        limitado de aparelhos ao mesmo tempo. Uso que indique repasse da conta pode levar à suspensão.
      </li>
      <li>
        A cobrança é automática, mensal ou anual. Em caso de atraso, o acesso continua normal por 7 dias; do 7º ao 15º dia a
        conta fica só para consulta; a partir do 15º dia fica bloqueada até o pagamento. Os pedidos e arquivos ficam
        guardados por 60 dias após o bloqueio.
      </li>
      <li>
        Teste grátis: 3 dias, contados da primeira entrada, sem cartão e sem cobrança automática. Um teste por gráfica (o
        mesmo e-mail ou WhatsApp não ganha outro). Ao assinar, o período pago começa no dia do pagamento.
      </li>
      <li>Você pode cancelar quando quiser; o acesso segue até o fim do período já pago.</li>
      <li>O preço do plano Fundador fica travado enquanto a assinatura estiver ativa.</li>
      <li>
        Os dados dos seus clientes e as artes enviadas pertencem à sua gráfica e só são vistos pela sua equipe e pelo cliente
        que recebe o link.
      </li>
    </ol>
  );
}

export default function Terms() {
  return (
    <details className="terms">
      <summary>Ler os termos de uso</summary>
      <TermsList />
    </details>
  );
}
