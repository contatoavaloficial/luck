import { useEffect, useRef, useState } from "react";
import BrandMark from "../Brand.jsx";
import { TermsList } from "../Terms.jsx";
import { SUPABASE_KEY, SUPABASE_URL } from "../auth.js";
import { COMPANY } from "../config.js";
import Icon from "./Icon.jsx";
import { ApprovalDemo, LayersDemo, StudioDemo } from "./LandingDemos.jsx";

/*
 * Seções da página inicial, na ordem da conversa de venda: problema, Studio, Showcase, Flow,
 * tudo conectado, para quem é, como começar, planos, perguntas e encerramento.
 *
 * As telas são do sistema de verdade, com uma gráfica de exemplo (scripts/telas-pagina-inicial.mjs).
 * O Aval Intelligence (AI Studio) ainda não está liberado para os clientes: aparece como
 * "Em desenvolvimento". No lançamento, tire a etiqueta e ajuste os textos.
 * Planos, preços e limites vêm do banco (list_plans). Nenhum número de cliente, depoimento ou
 * desconto inventado.
 */

const IMG = `${import.meta.env.BASE_URL || "/"}landing/`;

const money = (value) =>
  Number(value).toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: Number(value) % 1 ? 2 : 0 });
// "Disponível até" guarda o primeiro instante em que deixa de valer: mostra o dia anterior.
const dateBR = (iso) => new Date(Date.parse(iso) - 1).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Sao_Paulo" });

/** Planos ativos do banco (a mesma função usada em #/assinar). null = carregando, [] = falhou. */
function usePublicPlans() {
  const [plans, setPlans] = useState(null);
  useEffect(() => {
    if (!SUPABASE_URL) {
      setPlans([]);
      return undefined;
    }
    let alive = true;
    fetch(`${SUPABASE_URL}/rest/v1/rpc/list_plans`, {
      method: "POST",
      headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json" },
      body: "{}",
    })
      .then((response) => (response.ok ? response.json() : []))
      .then((data) => alive && setPlans(Array.isArray(data) ? data : []))
      .catch(() => alive && setPlans([]));
    return () => {
      alive = false;
    };
  }, []);
  return plans;
}

/** Rola até uma seção sem mexer no endereço (o site usa o # para as rotas) e leva o foco junto. */
export function scrollToSection(id) {
  const target = document.getElementById(id);
  if (!target) return;
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  target.setAttribute("tabindex", "-1");
  target.focus({ preventScroll: true });
}

/** Contato comercial, antes de assinar. O suporte pelo WhatsApp continua só para assinantes. */
const SALES_LINK = `https://wa.me/${COMPANY.whatsapp}?text=${encodeURIComponent("Olá! Quero conhecer a Aval para a minha gráfica.")}`;

function Section({ id, className = "", title, lead, children }) {
  return (
    <section id={id} className={`ld-section ${className}`} aria-labelledby={`${id}-title`}>
      <div className="ld-wrap">
        <div className="ld-head">
          <h2 id={`${id}-title`} className="ld-title">
            {title}
          </h2>
          {lead && <p className="ld-lead">{lead}</p>}
        </div>
        {children}
      </div>
    </section>
  );
}

function Shot({ name, alt, phone = false, className = "" }) {
  return (
    <img
      className={`ld-shot ${phone ? "is-phone" : ""} ${className}`}
      src={`${IMG}${name}.webp`}
      alt={alt}
      width={phone ? 390 : 1280}
      height={phone ? 780 : 800}
      loading="lazy"
      decoding="async"
    />
  );
}

/* ---------- O problema ---------- */

const PAIRS = [
  ["Várias imagens de uniforme soltas no WhatsApp", "Um link com a camisa em 3D"],
  ["Explicar por mensagem como a peça vai ficar", "O cliente gira e vê frente, costas e mangas"],
  ["Refazer porque o cliente não entendeu a arte", "O ajuste é pedido olhando para a peça"],
  ["Versões e alterações perdidas na conversa", "Cada versão guardada no projeto, com data"],
  ["Modelos espalhados em pastas e celulares", "Uma vitrine organizada por categoria"],
  ["Aprovação que demora e ninguém sabe onde parou", "O painel mostra quem respondeu e quem falta"],
];

function Problem() {
  return (
    <Section
      id="problema"
      className="is-paper"
      title="Sua gráfica não precisa mais depender de apresentações improvisadas."
    >
      <div className="ld-versus">
        <figure>
          <div className="ld-mess" aria-hidden="true">
            <p className="ld-file f1">
              <img src={`${IMG}camisa-time.webp`} alt="" loading="lazy" width="300" height="300" />
              tigres_final.jpg
            </p>
            <p className="ld-file f2">
              <img src={`${IMG}camisa-time-costas.webp`} alt="" loading="lazy" width="300" height="300" />
              tigres_final_2.jpg
            </p>
            <p className="ld-file f3">
              <img src={`${IMG}camisa-time.webp`} alt="" loading="lazy" width="300" height="300" />
              tigres_final_CERTA.jpg
            </p>
            <p className="ld-bubble b1">Qual dessas é a última?</p>
            <p className="ld-bubble b2 is-me">Acho que é a de ontem</p>
            <p className="ld-bubble b3">E o número das costas?</p>
          </div>
          <figcaption>
            <strong>Antes</strong> Imagens soltas e informação espalhada.
          </figcaption>
        </figure>
        <figure>
          <div className="ld-clean">
            <Shot name="projeto" alt="Projeto Uniforme Tigres 2027 na Aval, com a versão atual, a resposta do cliente e o histórico" />
          </div>
          <figcaption>
            <strong>Com a Aval</strong> Um projeto, um link e o histórico completo.
          </figcaption>
        </figure>
      </div>
      <table className="ld-pairs">
        <thead className="ld-sr">
          <tr>
            <th scope="col">Antes</th>
            <th scope="col">Com a Aval</th>
          </tr>
        </thead>
        <tbody>
          {PAIRS.map(([before, after]) => (
            <tr key={before}>
              <td>{before}</td>
              <td>
                <span className="ld-check">
                  <Icon name="check" /> {after}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}

/* ---------- Showcase ---------- */

const SHOWCASE_STEPS = [
  "Crie ou selecione uma camisa",
  "Adicione o modelo ao Showcase",
  "Publique a sua vitrine",
  "Compartilhe o link ou o QR Code",
  "O cliente vê os seus modelos",
  "Abre a camisa em 3D",
  "Chama você no WhatsApp",
];

function Showcase() {
  return (
    <Section
      id="showcase"
      className="is-band"
      title="Sua gráfica com uma vitrine digital própria."
      lead="Organize seus modelos, compartilhe seu catálogo e permita que seus clientes descubram seus uniformes em 3D."
    >
      <div className="ld-stagepair">
        <Shot name="vitrine-computador" alt="Vitrine pública da Malharia Exemplo, com logo, categorias e oito uniformes" />
        <Shot name="vitrine-modelo-celular" phone alt="Uniforme aberto em 3D no celular, com os botões Quero uma dessa e Fazer uma encomenda" />
        <p className="ld-wa">
          <Icon name="whatsapp" />
          <span>
            <small>Mensagem que chega no WhatsApp da gráfica</small>
            Olá! Encontrei o modelo Tigres da Vila Titular na vitrine de vocês e gostaria de saber mais sobre ele.
          </span>
        </p>
      </div>
      <p className="ld-note">Telas reais, com uma gráfica de exemplo.</p>
      <ol className="ld-steps is-seven">
        {SHOWCASE_STEPS.map((text) => (
          <li key={text}>{text}</li>
        ))}
      </ol>
      <div className="ld-statement">
        <p>
          Seus modelos organizados. Sua marca em evidência. <span>Seus clientes mais perto da encomenda.</span>
        </p>
        <p className="ld-muted">
          Cada gráfica tem o próprio endereço, logo e capa. Os pedidos vão para o número que você cadastrou, nunca para a Aval. Não há carrinho nem
          pagamento na vitrine: a venda continua sendo sua.
        </p>
      </div>
    </Section>
  );
}

/* ---------- Tudo conectado ---------- */

const MODULES = [
  { name: "Studio", what: "Criação e visualização 3D", where: "Editor 3D", next: "O mesmo projeto vai para a vitrine ou para o cliente", to: "studio" },
  { name: "Showcase", what: "Vitrine digital e apresentação comercial", where: "Minha vitrine", next: "O interessado chama no WhatsApp e vira pedido", to: "showcase" },
  { name: "Flow", what: "Aprovações, clientes e produção", where: "Aprovações e Produção", next: "O que foi aprovado entra na fila até a entrega", to: "flow" },
];

function Platform() {
  return (
    <Section id="plataforma" title="Da criação à aprovação, tudo conectado." lead="Você monta a camisa uma vez. Ela segue da criação até a entrega sem refazer o trabalho.">
      <ol className="ld-modules">
        {MODULES.map((item) => (
          <li key={item.name}>
            <button type="button" onClick={() => scrollToSection(item.to)}>
              <h3>
                <small>Aval</small> {item.name}
              </h3>
              <p>{item.what}</p>
              <p className="ld-muted">No menu: {item.where}</p>
            </button>
            <p className="ld-next">
              <Icon name="arrowRight" /> {item.next}
            </p>
          </li>
        ))}
      </ol>
      <div className="ld-intel">
        <div className="ld-intel-copy">
          <span className="ld-tag">Em desenvolvimento</span>
          <h3>
            <small>Aval</small> Intelligence
          </h3>
          <p>
            O cliente mandou só um print? A inteligência artificial separa textos, escudo e fundo em camadas para você trocar o que precisar e aplicar na
            camisa.
          </p>
          <p className="ld-muted">Ainda não faz parte do teste nem dos planos. A demonstração usa uma arte de exemplo.</p>
        </div>
        <LayersDemo />
      </div>
    </Section>
  );
}

/* ---------- Para quem é ---------- */

const SEGMENTS = [
  ["time", "Uniformes esportivos", "Escudo, nome, número e patrocínio no lugar certo."],
  ["corrida", "Camisetas personalizadas", "Corridas, eventos, escolas e turmas."],
  ["empresa", "Uniformes profissionais", "Polos com o logo da empresa no peito."],
  ["basquete", "Moda esportiva", "Regatas e peças para treino e jogo."],
  ["longa", "Personalização têxtil", "Sublimação, serigrafia e malharia."],
];

function Audience() {
  return (
    <Section id="para-quem" className="is-band" title="Feita para quem transforma ideias em uniformes.">
      <ul className="ld-segments" tabIndex={0} aria-label="Tipos de gráfica">
        {SEGMENTS.map(([id, title, text]) => (
          <li key={id} className={`is-${id}`}>
            <img src={`${IMG}camisa-${id}.webp`} alt="" width="760" height="760" loading="lazy" decoding="async" />
            <h3>{title}</h3>
            <p>{text}</p>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/* ---------- Como começar ---------- */

const START = [
  ["Crie sua conta", "Com e-mail e WhatsApp. Leva poucos minutos."],
  ["Configure sua gráfica", "Nome, logo, WhatsApp e as medidas que você usa."],
  ["Crie seus primeiros modelos", "Um guia na tela mostra cada passo no editor."],
  ["Publique ou compartilhe", "Abra a vitrine ou mande um projeto pelo link."],
  ["Receba as respostas", "Aprovações no painel, encomendas no WhatsApp."],
];

function Start() {
  return (
    <Section id="como-comecar" className="is-paper" title="Sua gráfica pode começar em poucos passos.">
      <ol className="ld-start">
        {START.map(([title, text], index) => (
          <li key={title}>
            <span aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
            <h3>{title}</h3>
            <p>{text}</p>
          </li>
        ))}
      </ol>
    </Section>
  );
}

/* ---------- Planos ---------- */

const PLAN_FOR = {
  essencial: "Para começar com uma equipe enxuta.",
  profissional: "Para quem atende clientes todos os dias.",
  equipe: "Para gráficas com vários setores e atendentes.",
};

const isFounder = (plan) => plan.id === "fundador" || Boolean(plan.available_until) || plan.spots_left != null;

const INCLUDED = [
  "Studio 3D com sete modelos",
  "Link de aprovação e histórico de versões",
  "Showcase incluído, sem limite de modelos",
  "Painel de pedidos e produção",
  "Folha de produção em PDF",
  "Suporte pelo WhatsApp para assinantes",
];

function PlanCard({ plan, plans, yearly }) {
  const annual = yearly && plan.price_yearly;
  const founder = isFounder(plan);
  const saving = plan.price_yearly ? plan.price * 12 - plan.price_yearly : 0;
  // O destaque do Fundador é um fato: mesmos limites de outro plano, por menos.
  const twin = founder && plans.find((other) => !isFounder(other) && other.seat_limit === plan.seat_limit && other.max_active_orders === plan.max_active_orders);
  return (
    <li className={`ld-plan ${founder ? "is-founder" : ""}`}>
      <h3>{plan.name}</h3>
      <p className="ld-plan-for">
        {founder ? (twin ? `Os mesmos limites do ${twin.name}, em condição de lançamento.` : "Condição de lançamento.") : PLAN_FOR[plan.id] || plan.description}
      </p>
      <p className="ld-price">
        <strong>{money(annual ? plan.price_yearly : plan.price)}</strong>
        <span>{annual ? "/ano" : "/mês"}</span>
      </p>
      <p className="ld-price-alt">
        {annual
          ? saving > 0 && `Economia de ${money(saving)} em relação a 12 meses`
          : plan.price_yearly && `ou ${money(plan.price_yearly)}/ano${saving > 0 ? `, economia de ${money(saving)}` : ""}`}
      </p>
      <ul className="ld-limits">
        <li>{plan.seat_limit ? `Até ${plan.seat_limit} pessoas na equipe` : "Equipe sem limite de pessoas"}</li>
        <li>{plan.max_active_orders ? `Até ${plan.max_active_orders} projetos ativos` : "Projetos ilimitados"}</li>
        {plan.device_limit && <li>{plan.device_limit} aparelhos conectados por pessoa</li>}
        {founder && <li>Preço travado enquanto a assinatura estiver ativa</li>}
      </ul>
      <a className={`ld-btn ${founder ? "ld-btn-main" : ""}`} href={`#/assinar?plano=${encodeURIComponent(plan.id)}&ciclo=${annual ? "anual" : "mensal"}`}>
        Assinar o {plan.name}
      </a>
      {founder && (plan.available_until || plan.spots_left != null) && (
        <p className="ld-plan-terms">
          {plan.available_until && `Contratação até ${dateBR(plan.available_until)}`}
          {plan.available_until && plan.spots_left != null && ", "}
          {plan.spots_left != null && `${plan.spots_left} vagas`}.
        </p>
      )}
    </li>
  );
}

function Plans() {
  const plans = usePublicPlans();
  const [yearly, setYearly] = useState(false);
  const hasYearly = (plans || []).some((plan) => plan.price_yearly);
  return (
    <Section
      id="planos"
      title="Escolha o plano que acompanha sua gráfica."
      lead="Todos têm as mesmas ferramentas. O que muda é o tamanho da equipe e a quantidade de projetos ativos."
    >
      {hasYearly && (
        <div className="ld-seg ld-cycle" role="group" aria-label="Forma de cobrança">
          <button type="button" aria-pressed={!yearly} onClick={() => setYearly(false)}>
            Mensal
          </button>
          <button type="button" aria-pressed={yearly} onClick={() => setYearly(true)}>
            Anual
          </button>
        </div>
      )}
      {plans === null && <p className="ld-muted ld-plans-wait">Carregando os planos…</p>}
      {plans?.length === 0 && (
        <p className="ld-muted">
          Não foi possível carregar os planos agora. <a href="#/assinar">Ver os planos na página de assinatura</a>.
        </p>
      )}
      {plans?.length > 0 && (
        <ul className="ld-plans">
          {plans.map((plan) => (
            <PlanCard key={plan.id} plan={plan} plans={plans} yearly={yearly} />
          ))}
        </ul>
      )}
      <div className="ld-included">
        <h3>Em todos os planos</h3>
        <ul>
          {INCLUDED.map((text) => (
            <li key={text} className="ld-check">
              <Icon name="check" /> {text}
            </li>
          ))}
        </ul>
        <p className="ld-muted">Pagamento no Pix, no cartão ou no boleto. Antes de assinar, você pode testar por 3 dias sem informar cartão.</p>
      </div>
    </Section>
  );
}

/* ---------- Perguntas ---------- */

const FAQ = [
  [
    "O que é a Aval?",
    "Uma plataforma para gráficas criarem uniformes em 3D, apresentarem os modelos em uma vitrine própria e receberem a aprovação dos clientes pelo site, com pedidos e produção no mesmo painel.",
  ],
  [
    "Para quem a plataforma foi desenvolvida?",
    "Para gráficas de uniformes esportivos, camisetas personalizadas e uniformes profissionais, e para quem trabalha com sublimação, serigrafia e malharia.",
  ],
  ["Preciso instalar algum programa?", "Não. A Aval funciona no navegador do computador e do celular. Seus clientes também não instalam nada."],
  [
    "Como funciona a criação 3D?",
    "Você escolhe o modelo da camisa, pinta cada parte e aplica as suas artes em PNG, JPG, WEBP ou SVG na frente, nas costas e nas mangas. Também dá para escrever textos no próprio editor. A camisa aparece pronta e gira na tela.",
  ],
  [
    "Posso compartilhar meus modelos com clientes?",
    "Sim, de duas formas. O link do projeto serve para um cliente ver e aprovar. A vitrine serve para divulgar vários modelos para qualquer pessoa.",
  ],
  [
    "Cada gráfica possui sua própria vitrine?",
    "Sim. Ela tem endereço, nome, logo e capa da sua gráfica, além de um QR Code para divulgar. Está incluída em todos os planos, sem limite de modelos.",
  ],
  ["O cliente precisa criar uma conta?", "Não. O link do projeto e a vitrine abrem direto, sem cadastro."],
  [
    "Como funciona o contato pelo WhatsApp?",
    "Na vitrine, os botões “Quero uma dessa” e “Fazer uma encomenda” abrem o WhatsApp que a sua gráfica cadastrou, com o nome do modelo já escrito. A conversa é sua: a Aval não participa.",
  ],
  [
    "Como funciona a aprovação?",
    "O cliente abre o link, gira a camisa e toca em aprovar ou solicitar alteração. A resposta aparece no seu painel, com nome, data e versão. Se ele pedir um ajuste, você envia a nova versão no mesmo link.",
  ],
  [
    "Como funciona o teste grátis?",
    "São 3 dias contados da primeira entrada, sem cartão e sem cobrança automática. É um teste por gráfica. Se você assinar, tudo o que fez continua na conta e o período pago começa no dia do pagamento.",
  ],
  ["Posso cancelar minha assinatura?", "Sim, quando quiser, em Minha conta. Nada mais é cobrado e o acesso segue até o fim do período já pago."],
  [
    "Meus projetos continuam salvos?",
    "Sim. Projetos, versões e artes ficam guardados na sua conta. Se a assinatura for bloqueada por falta de pagamento, eles ficam guardados por 60 dias.",
  ],
];

/* ---------- Encerramento ---------- */

function Footer() {
  const terms = useRef(null);
  const link = (id, label) => (
    <li>
      <button type="button" onClick={() => scrollToSection(id)}>
        {label}
      </button>
    </li>
  );
  return (
    <footer className="ld-footer">
      <div className="ld-wrap ld-footer-in">
        <div className="ld-footer-brand">
          <BrandMark height={26} />
          <p className="ld-footer-line">Mostrou. Aprovou. Produziu.</p>
          <p>Uniformes em 3D, vitrine digital e aprovação para gráficas.</p>
        </div>
        <nav aria-label="Rodapé" className="ld-footer-cols">
          <div>
            <h3>Plataforma</h3>
            <ul>
              {link("studio", "Aval Studio")}
              {link("showcase", "Aval Showcase")}
              {link("flow", "Aval Flow")}
              {link("plataforma", "Tudo conectado")}
            </ul>
          </div>
          <div>
            <h3>Conhecer</h3>
            <ul>
              {link("como-comecar", "Como começar")}
              {link("planos", "Planos")}
              {link("perguntas", "Perguntas frequentes")}
              <li>
                <a href="#/teste">Teste grátis</a>
              </li>
            </ul>
          </div>
          <div>
            <h3>Conta e suporte</h3>
            <ul>
              <li>
                <a href="#/entrar">Entrar</a>
              </li>
              <li>
                <a href={SALES_LINK} target="_blank" rel="noopener noreferrer">
                  Falar com vendas
                </a>
              </li>
              <li>
                <a href="https://www.instagram.com/aval.group" target="_blank" rel="noopener noreferrer">
                  Instagram @aval.group
                </a>
              </li>
              <li>
                <button type="button" onClick={() => terms.current?.showModal()}>
                  Termos de uso
                </button>
              </li>
            </ul>
            <p>Já é assinante? O suporte fica em Minha conta.</p>
          </div>
        </nav>
      </div>
      <dialog ref={terms} className="ld-dialog" aria-labelledby="ld-terms-title" onClick={(event) => event.target === terms.current && terms.current.close()}>
        <div>
          <h2 id="ld-terms-title">Termos de uso</h2>
          <TermsList />
          <button type="button" className="ld-btn" onClick={() => terms.current?.close()}>
            Fechar
          </button>
        </div>
      </dialog>
    </footer>
  );
}

export default function LandingSections({ device }) {
  return (
    <>
      <Problem />
      <StudioDemo device={device} />
      <Showcase />
      <Section
        id="flow"
        className="is-paper"
        title="A aprovação deixa de ser uma conversa perdida no WhatsApp."
        lead="Você manda um link. O cliente abre no celular, gira a camisa e responde, sem conta e sem aprender um sistema novo. Responda como se fosse ele:"
      >
        <ApprovalDemo />
      </Section>
      <Platform />
      <Audience />
      <Start />
      <Plans />
      <Section id="perguntas" className="ld-faq-section" title="Perguntas frequentes">
        <div className="ld-faq">
          {FAQ.map(([question, answer]) => (
            <details key={question} name="faq">
              <summary>{question}</summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
      </Section>
      <section className="ld-final" aria-labelledby="ld-final-title">
        <div className="ld-wrap ld-final-in">
          <div>
            <h2 id="ld-final-title" className="ld-title">
              Sua gráfica merece apresentar seu trabalho de outro jeito.
            </h2>
            <p className="ld-lead">Crie seus modelos, apresente em 3D e transforme sua maneira de atender seus clientes.</p>
            <div className="ld-final-actions">
              <a className="ld-btn ld-btn-ink ld-btn-lg" href="#/teste">
                Começar meu teste grátis
              </a>
              <button type="button" className="ld-btn ld-btn-lg" onClick={() => scrollToSection("planos")}>
                Ver planos
              </button>
            </div>
          </div>
          <img src={`${IMG}camisa-final.webp`} alt="" width="760" height="760" loading="lazy" decoding="async" />
        </div>
      </section>
      <Footer />
    </>
  );
}
