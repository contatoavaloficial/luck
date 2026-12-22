import { useEffect, useState } from "react";
import BrandMark, { BrandTagline } from "../Brand.jsx";
import { SUPABASE_KEY, SUPABASE_URL } from "../auth.js";
import { SHOWCASE_MODELS } from "./catalog.js";
import "./landing.css";

/*
 * Parte comercial da página inicial (abaixo da demonstração 3D da primeira tela).
 * Tudo aqui é texto e imagem estática: o 3D continua só na primeira tela.
 * Planos e preços vêm do banco (list_plans): nada de preço fixo no código além do
 * aviso de carregamento. Nenhum número de cliente, depoimento ou desconto inventado.
 */

const money = (value) =>
  Number(value).toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: Number(value) % 1 ? 2 : 0 });
// "Disponível até" guarda o primeiro instante em que deixa de valer: mostra o dia anterior.
const dateBR = (iso) => new Date(Date.parse(iso) - 1).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Sao_Paulo" });

/** Planos ativos do banco (a mesma função usada em #/assinar). null = carregando, [] = falhou. */
export function usePublicPlans() {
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

/** Rola até uma seção sem mexer no endereço (o site usa o # para as rotas). */
export function scrollToSection(id) {
  const target = document.getElementById(id);
  if (!target) return;
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
}

/** Seções que aparecem no menu do topo e no rodapé: [id, nome]. */
export const LANDING_LINKS = [
  ["como-funciona", "Como funciona"],
  ["showcase", "Showcase"],
  ["planos", "Planos"],
  ["perguntas", "Perguntas"],
];

const JOURNEY = [
  { icon: "fa-shirt", title: "Crie o uniforme", text: "Escolha o modelo, as cores e aplique logos, patrocinadores, nomes e números no editor 3D." },
  { icon: "fa-display", title: "Apresente ao cliente", text: "Mostre a camisa girando em 3D, de frente, costas e lado, no computador ou no celular." },
  { icon: "fa-link", title: "Compartilhe para aprovação", text: "Envie um link. O cliente abre no celular, sem conta, e aprova ou pede alteração ali mesmo." },
  { icon: "fa-clipboard-check", title: "Organize o pedido", text: "Cada resposta fica no projeto, com o histórico de versões, e o pedido segue para a produção." },
];

const BENEFITS = [
  { icon: "fa-cube", title: "Criação em 3D", text: "Sete modelos reais de camisa, cores livres e artes aplicadas no lugar certo." },
  { icon: "fa-store", title: "Vitrine digital própria", text: "Um catálogo com o nome, as cores e o WhatsApp da sua gráfica." },
  { icon: "fa-share-nodes", title: "Compartilhamento por link", text: "Um link para cada projeto e um para a vitrine, com QR Code." },
  { icon: "fa-mobile-screen", title: "Feito para o celular", text: "Seu cliente gira a camisa com o dedo, sem instalar nada." },
  { icon: "fa-circle-check", title: "Aprovação registrada", text: "Aprovou ou pediu alteração: fica anotado com data e versão." },
  { icon: "fa-table-columns", title: "Organização comercial", text: "Pedidos, etapas e equipe no mesmo painel." },
  { icon: "fa-clock-rotate-left", title: "Histórico de projetos", text: "Cada mudança vira uma versão. Nada se perde entre uma conversa e outra." },
];

const SHOWCASE_STEPS = ["Escolha seus modelos", "Publique sua vitrine", "Compartilhe o link", "Receba interessados pelo WhatsApp"];

const FAQ = [
  ["Preciso instalar algum programa?", "Não. A Aval funciona no navegador do computador e do celular. Seus clientes também não instalam nada."],
  [
    "Como funciona o teste grátis?",
    "São 3 dias contados da primeira entrada, sem cartão e sem cobrança automática. Um teste por gráfica. Se assinar, tudo o que você fez no teste continua lá, e o período pago começa no dia do pagamento.",
  ],
  [
    "Como crio minha primeira camisa?",
    "Depois de entrar, abra o editor, escolha o modelo e as cores e envie as artes (logo, patrocinadores, nomes e números). Um guia na tela mostra cada passo na primeira vez.",
  ],
  [
    "Como compartilho com meus clientes?",
    "No editor, gere o link de apresentação e mande pelo WhatsApp ou e-mail. O cliente vê a camisa em 3D e responde por ali.",
  ],
  [
    "Como funciona o Showcase?",
    "É a vitrine pública da sua gráfica. Você escolhe quais projetos do editor entram nela, dá nome, descrição e categoria, e publica. Ela ganha um endereço próprio e um QR Code para divulgar. O Showcase está incluído em todos os planos, sem limite de modelos.",
  ],
  ["O cliente precisa criar uma conta?", "Não. Tanto o link de aprovação quanto a vitrine abrem direto, sem cadastro."],
  [
    "Como o cliente entra em contato?",
    "Na vitrine, pelos botões \"Quero uma dessa\" e \"Fazer uma encomenda\", que abrem o WhatsApp da sua gráfica com o nome do modelo já escrito. No link de aprovação, ele aprova ou pede alteração na própria página e você vê a resposta no painel.",
  ],
  [
    "Posso usar meu próprio WhatsApp?",
    "Sim, e é obrigatório: a vitrine só é publicada com o WhatsApp da sua gráfica. As mensagens dos clientes vão direto para você, nunca para a Aval.",
  ],
  [
    "Posso ocultar modelos?",
    "Sim. Você oculta, mostra de novo, reordena ou tira um modelo da vitrine quando quiser. Tirar da vitrine não apaga o projeto.",
  ],
  ["Posso cancelar?", "Sim, quando quiser, em Minha conta. Nada mais é cobrado e o acesso segue até o fim do período já pago."],
  [
    "Meus projetos continuam salvos?",
    "Sim. Projetos, versões e artes ficam guardados na sua conta. Se a assinatura for bloqueada por falta de pagamento, eles ficam guardados por 60 dias.",
  ],
];

function Section({ id, className = "", title, lead, children }) {
  return (
    <section id={id} className={`ld-section ${className}`} aria-labelledby={`${id}-title`}>
      <div className="ld-wrap">
        <h2 id={`${id}-title`} className="ld-title">
          {title}
        </h2>
        {lead && <p className="ld-lead">{lead}</p>}
        {children}
      </div>
    </section>
  );
}

/** "Ver como cliente": simulação do link de aprovação (nada é salvo nem enviado). */
function ClientSimulation() {
  const models = SHOWCASE_MODELS.slice(0, 3);
  const [model, setModel] = useState(models[0]);
  const [answer, setAnswer] = useState(null);
  return (
    <div className="ld-sim">
      <div className="ld-phone" aria-label="Simulação da tela do cliente">
        <div className="ld-phone-top">
          <span>Projeto: Time da Rua 12</span>
          <span className="ld-tag">Simulação</span>
        </div>
        <img src={model.thumb} alt={`Camisa em 3D: ${model.name}`} width="240" height="240" />
        <div className="ld-phone-models" role="radiogroup" aria-label="Modelo">
          {models.map((item) => (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={item.id === model.id}
              className={item.id === model.id ? "is-on" : ""}
              onClick={() => {
                setModel(item);
                setAnswer(null);
              }}
            >
              {item.name.replace("Camiseta ", "").replace("Camisa ", "")}
            </button>
          ))}
        </div>
        {answer ? (
          <p className={`ld-answer ${answer}`} role="status">
            {answer === "ok"
              ? "Aprovado. Na vida real, a gráfica vê \"Aprovado\" no painel, com a data e a versão."
              : "Alteração pedida. Na vida real, o pedido do cliente chega no painel da gráfica."}
            <button type="button" className="ld-link" onClick={() => setAnswer(null)}>
              Refazer
            </button>
          </p>
        ) : (
          <div className="ld-phone-actions">
            <button type="button" className="ld-btn ld-btn-main" onClick={() => setAnswer("ok")}>
              <i className="fa-solid fa-check" aria-hidden="true" /> Aprovar
            </button>
            <button type="button" className="ld-btn" onClick={() => setAnswer("change")}>
              <i className="fa-solid fa-pen" aria-hidden="true" /> Solicitar alteração
            </button>
          </div>
        )}
      </div>
      <div className="ld-sim-text">
        <h3>Modo cliente</h3>
        <p>
          É assim que o seu cliente recebe o projeto: abre o link no celular, gira a camisa em 3D, vê frente e costas e responde
          com um toque.
        </p>
        <p className="ld-note">Exemplo ilustrativo: o projeto e as respostas acima são uma simulação e não são salvos.</p>
        <h3>Modo criar</h3>
        <p>
          A camisa no topo da página é o mesmo 3D do editor. Troque o modelo e a cor e gire à vontade, sem cadastro.
        </p>
        <button type="button" className="ld-btn" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>
          <i className="fa-solid fa-arrow-up" aria-hidden="true" /> Voltar para a demonstração 3D
        </button>
      </div>
    </div>
  );
}

/** Vitrine ilustrativa: miniaturas reais dos modelos 3D, sem gráfica nem números inventados. */
function ShowcasePreview() {
  return (
    <figure className="ld-vitrine" aria-label="Exemplo ilustrativo de vitrine">
      <div className="ld-vitrine-head">
        <span className="ld-vitrine-logo" aria-hidden="true">
          <i className="fa-solid fa-store" />
        </span>
        <span>
          <strong>Sua gráfica</strong>
          <small>Uniformes esportivos</small>
        </span>
      </div>
      <div className="ld-vitrine-tabs" aria-hidden="true">
        <span className="is-on">Todos</span>
        <span>Futebol</span>
        <span>Corrida</span>
        <span>Empresas</span>
      </div>
      <ul className="ld-vitrine-grid">
        {SHOWCASE_MODELS.slice(0, 4).map((model) => (
          <li key={model.id}>
            <img src={model.thumb} alt="" loading="lazy" decoding="async" width="240" height="240" />
            <span>{model.name}</span>
          </li>
        ))}
      </ul>
      <div className="ld-vitrine-cta" aria-hidden="true">
        <span>
          <i className="fa-brands fa-whatsapp" /> Quero uma dessa
        </span>
        <span>Fazer uma encomenda</span>
      </div>
      <figcaption className="ld-note">Exemplo ilustrativo com os modelos 3D reais da Aval.</figcaption>
    </figure>
  );
}

function PlanCard({ plan, cycle }) {
  const yearly = cycle === "anual" && plan.price_yearly;
  const founder = plan.id === "fundador" || plan.available_until || plan.spots_left != null;
  const features = [
    plan.seat_limit ? `Até ${plan.seat_limit} ${plan.seat_limit === 1 ? "pessoa" : "pessoas"} na equipe` : "Equipe sem limite de pessoas",
    plan.max_active_orders ? `Até ${plan.max_active_orders} projetos ativos` : "Projetos ilimitados",
    "Editor 3D e link de aprovação",
    "Showcase incluído, sem limite de modelos",
  ];
  if (plan.device_limit) features.push(`Até ${plan.device_limit} aparelhos conectados por pessoa`);
  return (
    <li className={`ld-plan ${founder ? "is-founder" : ""}`}>
      <h3>{plan.name}</h3>
      {plan.description && <p className="ld-plan-desc">{plan.description}</p>}
      <p className="ld-price">
        {yearly ? (
          <>
            <strong>{money(plan.price_yearly)}</strong>
            <span>/ano</span>
            <small>equivale a {money(Math.round((plan.price_yearly / 12) * 100) / 100)}/mês</small>
          </>
        ) : (
          <>
            <strong>{money(plan.price)}</strong>
            <span>/mês</span>
            {plan.price_yearly ? <small>ou {money(plan.price_yearly)}/ano</small> : null}
          </>
        )}
      </p>
      {founder && (
        <p className="ld-founder">
          Condição de lançamento: o preço fica travado enquanto a assinatura estiver ativa.
          {plan.available_until ? ` Disponível até ${dateBR(plan.available_until)}.` : ""}
          {plan.spots_left != null ? ` Vagas restantes: ${plan.spots_left}.` : ""}
        </p>
      )}
      <ul className="ld-features">
        {features.map((text) => (
          <li key={text}>
            <i className="fa-solid fa-check" aria-hidden="true" /> {text}
          </li>
        ))}
      </ul>
      <a className="ld-btn" href={`#/assinar?plano=${encodeURIComponent(plan.id)}&ciclo=${yearly ? "anual" : "mensal"}`}>
        Assinar o {plan.name}
      </a>
    </li>
  );
}

function Plans({ plans }) {
  const [cycle, setCycle] = useState("mensal");
  const hasYearly = (plans || []).some((plan) => plan.price_yearly);
  return (
    <Section
      id="planos"
      className="ld-plans-section"
      title="Planos"
      lead="Comece com 3 dias grátis, sem cartão. Depois, pague no Pix, no cartão ou no boleto. Todos os planos têm o editor 3D, o link de aprovação e o Showcase."
    >
      {hasYearly && (
        <div className="ld-cycle" role="radiogroup" aria-label="Forma de cobrança">
          {[
            ["mensal", "Mensal"],
            ["anual", "Anual (12 meses pelo preço de 10)"],
          ].map(([id, label]) => (
            <button key={id} type="button" role="radio" aria-checked={cycle === id} className={cycle === id ? "is-on" : ""} onClick={() => setCycle(id)}>
              {label}
            </button>
          ))}
        </div>
      )}
      {plans === null && <p className="ld-muted">Carregando os planos…</p>}
      {plans && plans.length === 0 && (
        <p className="ld-muted">
          Não foi possível carregar os planos agora. <a href="#/assinar">Ver os planos na página de assinatura</a>.
        </p>
      )}
      {plans && plans.length > 0 && (
        <ul className="ld-plans">
          {plans.map((plan) => (
            <PlanCard key={plan.id} plan={plan} cycle={cycle} />
          ))}
        </ul>
      )}
      <p className="ld-muted ld-center">
        <a className="ld-btn ld-btn-main" href="#/teste">
          Testar grátis por 3 dias <i className="fa-solid fa-arrow-right" aria-hidden="true" />
        </a>
      </p>
    </Section>
  );
}

export default function LandingSections({ plans }) {
  return (
    <div className="ld" id="conheca">
      <Section
        id="como-funciona"
        title="Do mockup à aprovação, sem confusão no WhatsApp."
        lead="A Aval junta a criação em 3D, a apresentação ao cliente e a aprovação no mesmo lugar."
      >
        <ol className="ld-steps">
          {JOURNEY.map((step, index) => (
            <li key={step.title}>
              <span className="ld-step-n" aria-hidden="true">
                {index + 1}
              </span>
              <i className={`fa-solid ${step.icon}`} aria-hidden="true" />
              <h3>{step.title}</h3>
              <p>{step.text}</p>
            </li>
          ))}
        </ol>
      </Section>

      <Section
        id="cliente"
        title="Veja como o seu cliente vai receber."
        lead="Experimente os dois lados: crie na demonstração 3D lá em cima e responda como cliente aqui."
      >
        <ClientSimulation />
      </Section>

      <Section
        id="showcase"
        className="ld-showcase"
        title="Sua gráfica também merece uma vitrine profissional."
        lead="Transforme seus modelos em um catálogo digital interativo. Compartilhe um link com seus clientes, apresente seus uniformes em 3D e receba pedidos diretamente no WhatsApp da sua empresa."
      >
        <div className="ld-showcase-body">
          <ol className="ld-flow">
            {SHOWCASE_STEPS.map((text, index) => (
              <li key={text}>
                <span className="ld-step-n" aria-hidden="true">
                  {index + 1}
                </span>
                {text}
              </li>
            ))}
          </ol>
          <ShowcasePreview />
        </div>
      </Section>

      <Section id="beneficios" title="Tudo o que a sua gráfica precisa para mostrar e aprovar.">
        <ul className="ld-benefits">
          {BENEFITS.map((item) => (
            <li key={item.title}>
              <i className={`fa-solid ${item.icon}`} aria-hidden="true" />
              <h3>{item.title}</h3>
              <p>{item.text}</p>
            </li>
          ))}
        </ul>
      </Section>

      <Plans plans={plans} />

      <Section id="perguntas" title="Perguntas frequentes">
        <div className="ld-faq">
          {FAQ.map(([question, answer]) => (
            <details key={question}>
              <summary>{question}</summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
      </Section>

      <section className="ld-final" aria-labelledby="ld-final-title">
        <div className="ld-wrap">
          <h2 id="ld-final-title" className="ld-title">
            Mostrou. Aprovou. Produziu.
          </h2>
          <p className="ld-lead">Teste a Aval por 3 dias com os seus próprios projetos. Sem cartão.</p>
          <div className="ld-final-actions">
            <a className="ld-btn ld-btn-main" href="#/teste">
              Testar grátis por 3 dias <i className="fa-solid fa-arrow-right" aria-hidden="true" />
            </a>
            <a className="ld-btn" href="#/entrar">
              Já sou cliente: entrar
            </a>
          </div>
        </div>
        <footer className="ld-footer">
          <span className="ld-footer-brand">
            <BrandMark height={22} />
            <BrandTagline />
          </span>
          <nav className="ld-footer-links" aria-label="Rodapé">
            {LANDING_LINKS.map(([id, label]) => (
              <button key={id} type="button" onClick={() => scrollToSection(id)}>
                {label}
              </button>
            ))}
            <a href="#/entrar">Entrar</a>
            <a href="#/teste">Criar conta</a>
          </nav>
        </footer>
      </section>
    </div>
  );
}
