"""Testes de etapas condicionais e saidas de etapa (`is_conditional` + `routes`).

Contexto: processos reais tem decisoes e retornos (ex.: "se conforme, va
para a etapa 14; se nao conforme, etapa 10"). Cada etapa pode declarar:

- `is_conditional`: a etapa so acontece em alguns casos (ex.: pendencias).
- `routes`: lista de saidas `{label, target_step_id}` apontando para outras
  etapas DO MESMO processo. Lista vazia = segue para a proxima na ordem.

Cobre:
- Criacao/edicao com os campos novos e valores padrao
- Validacao de destino (outro processo, inexistente, a propria etapa) ->
  400 INVALID_STEP_ROUTE
- Validacao de schema (label vazio, mais de 5 saidas) -> 422
- Apagar a etapa de destino remove as saidas que apontavam para ela
- GET /flow expoe os campos
- Proposta de edicao (B-30): clone remapeia destinos para as etapas da
  proposta; merge na aprovacao remapeia para os ids finais do original
"""

from uuid import UUID, uuid4

from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.core.enums import UserRole, UserStatus
from app.core.security import create_access_token, hash_password
from app.models.flow_step import FlowStep
from app.models.sector import Sector
from app.models.user import User


def _create_user(
    session: Session, *, email: str, role: UserRole = UserRole.USER
) -> User:
    user = User(
        name=f"User {email}",
        email=email,
        siape="5555555",
        sector="PROAD",
        password_hash=hash_password("senhaForte123"),
        role=role,
        status=UserStatus.APPROVED,
    )
    session.add(user)
    session.commit()
    session.refresh(user)
    return user


def _create_sector(session: Session, *, acronym: str = "CGEO") -> Sector:
    sector = Sector(name=f"Setor {acronym}", acronym=acronym)
    session.add(sector)
    session.commit()
    session.refresh(sector)
    return sector


def _headers(user: User) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(user.id, user.role)}"}


def _create_process(client: TestClient, headers: dict) -> dict:
    response = client.post(
        "/processes",
        json={
            "title": "Empenho",
            "short_description": "Curta",
            "full_description": "Longa",
            "category": "FINANCEIRO",
            "estimated_time": "20 dias",
            "requirements": [],
        },
        headers=headers,
    )
    assert response.status_code == 201, response.text
    return response.json()


def _create_step(
    client: TestClient, process_id: str, sector_id: UUID, headers: dict, **overrides
):
    payload = {
        "sector_id": str(sector_id),
        "order": 1,
        "title": "Etapa",
        "description": "Descricao",
        "responsible": "CGEO",
        "estimated_time": "1 dia util",
    }
    payload.update(overrides)
    return client.post(f"/processes/{process_id}/steps", json=payload, headers=headers)


def _setup(client: TestClient, session: Session):
    """Autor + setor + processo DRAFT com 3 etapas (ordens 1, 2, 3)."""
    author = _create_user(session, email="autor.rotas@ifam.edu.br")
    sector = _create_sector(session)
    process = _create_process(client, _headers(author))
    steps = []
    for order in (1, 2, 3):
        response = _create_step(
            client,
            process["id"],
            sector.id,
            _headers(author),
            order=order,
            title=f"Etapa {order}",
        )
        assert response.status_code == 201, response.text
        steps.append(response.json())
    return author, sector, process, steps


def _publish(client: TestClient, process_id: str, author: User, admin: User) -> None:
    submit = client.post(
        f"/processes/{process_id}/submit-for-review", headers=_headers(author)
    )
    assert submit.status_code == 200, submit.text
    approve = client.post(
        f"/admin/processes/{process_id}/approve", headers=_headers(admin)
    )
    assert approve.status_code == 200, approve.text


# ---------- Criacao e edicao ----------


def test_criar_etapa_sem_campos_novos_usa_padroes(client: TestClient, session: Session):
    author, sector, process, _steps = _setup(client, session)

    response = _create_step(client, process["id"], sector.id, _headers(author), order=4)

    assert response.status_code == 201
    body = response.json()
    assert body["is_conditional"] is False
    assert body["routes"] == []


def test_criar_etapa_condicional_com_saidas(client: TestClient, session: Session):
    author, sector, process, steps = _setup(client, session)

    response = _create_step(
        client,
        process["id"],
        sector.id,
        _headers(author),
        order=4,
        is_conditional=True,
        routes=[
            {"label": "Conforme", "target_step_id": steps[2]["id"]},
            {"label": "Nao conforme", "target_step_id": steps[0]["id"]},
        ],
    )

    assert response.status_code == 201, response.text
    body = response.json()
    assert body["is_conditional"] is True
    assert body["routes"] == [
        {"label": "Conforme", "target_step_id": steps[2]["id"]},
        {"label": "Nao conforme", "target_step_id": steps[0]["id"]},
    ]


def test_atualizar_saidas_e_condicional(client: TestClient, session: Session):
    author, _sector, process, steps = _setup(client, session)

    response = client.patch(
        f"/processes/{process['id']}/steps/{steps[0]['id']}",
        json={
            "is_conditional": True,
            "routes": [{"label": "Retorno", "target_step_id": steps[2]["id"]}],
        },
        headers=_headers(author),
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["is_conditional"] is True
    assert body["routes"] == [{"label": "Retorno", "target_step_id": steps[2]["id"]}]


def test_patch_sem_routes_preserva_saidas(client: TestClient, session: Session):
    author, _sector, process, steps = _setup(client, session)
    url = f"/processes/{process['id']}/steps/{steps[0]['id']}"
    client.patch(
        url,
        json={"routes": [{"label": "Retorno", "target_step_id": steps[2]["id"]}]},
        headers=_headers(author),
    )

    response = client.patch(
        url, json={"title": "Novo titulo"}, headers=_headers(author)
    )

    assert response.status_code == 200
    assert response.json()["routes"] == [
        {"label": "Retorno", "target_step_id": steps[2]["id"]}
    ]


def test_patch_routes_vazio_limpa_saidas(client: TestClient, session: Session):
    author, _sector, process, steps = _setup(client, session)
    url = f"/processes/{process['id']}/steps/{steps[0]['id']}"
    client.patch(
        url,
        json={"routes": [{"label": "Retorno", "target_step_id": steps[2]["id"]}]},
        headers=_headers(author),
    )

    response = client.patch(url, json={"routes": []}, headers=_headers(author))

    assert response.status_code == 200
    assert response.json()["routes"] == []


def test_patch_is_conditional_null_e_ignorado(client: TestClient, session: Session):
    """`null` explicito nao pode apagar o booleano (coluna NOT NULL)."""
    author, _sector, process, steps = _setup(client, session)
    url = f"/processes/{process['id']}/steps/{steps[0]['id']}"
    client.patch(url, json={"is_conditional": True}, headers=_headers(author))

    response = client.patch(
        url, json={"is_conditional": None, "routes": None}, headers=_headers(author)
    )

    assert response.status_code == 200, response.text
    assert response.json()["is_conditional"] is True


# ---------- Validacao de destino (regra de negocio -> 400) ----------


def test_saida_para_etapa_de_outro_processo_retorna_400(
    client: TestClient, session: Session
):
    author, sector, process, _steps = _setup(client, session)
    other = _create_process(client, _headers(author))
    other_step = _create_step(client, other["id"], sector.id, _headers(author)).json()

    response = _create_step(
        client,
        process["id"],
        sector.id,
        _headers(author),
        order=4,
        routes=[{"label": "Vai", "target_step_id": other_step["id"]}],
    )

    assert response.status_code == 400
    assert response.json()["error"]["code"] == "INVALID_STEP_ROUTE"


def test_saida_para_etapa_inexistente_retorna_400(client: TestClient, session: Session):
    author, sector, process, _steps = _setup(client, session)

    response = _create_step(
        client,
        process["id"],
        sector.id,
        _headers(author),
        order=4,
        routes=[{"label": "Vai", "target_step_id": str(uuid4())}],
    )

    assert response.status_code == 400
    assert response.json()["error"]["code"] == "INVALID_STEP_ROUTE"


def test_saida_para_a_propria_etapa_retorna_400(client: TestClient, session: Session):
    author, _sector, process, steps = _setup(client, session)

    response = client.patch(
        f"/processes/{process['id']}/steps/{steps[0]['id']}",
        json={"routes": [{"label": "Loop", "target_step_id": steps[0]["id"]}]},
        headers=_headers(author),
    )

    assert response.status_code == 400
    assert response.json()["error"]["code"] == "INVALID_STEP_ROUTE"


# ---------- Validacao de schema (422) ----------


def test_saida_com_label_vazio_retorna_422(client: TestClient, session: Session):
    author, sector, process, steps = _setup(client, session)

    response = _create_step(
        client,
        process["id"],
        sector.id,
        _headers(author),
        order=4,
        routes=[{"label": "", "target_step_id": steps[0]["id"]}],
    )

    assert response.status_code == 422


def test_mais_de_cinco_saidas_retorna_422(client: TestClient, session: Session):
    author, sector, process, steps = _setup(client, session)

    response = _create_step(
        client,
        process["id"],
        sector.id,
        _headers(author),
        order=4,
        routes=[{"label": f"S{i}", "target_step_id": steps[0]["id"]} for i in range(6)],
    )

    assert response.status_code == 422


# ---------- Autorizacao (os campos novos nao abrem brecha) ----------


def test_saidas_sem_auth_retorna_401(client: TestClient, session: Session):
    _author, _sector, process, steps = _setup(client, session)

    response = client.patch(
        f"/processes/{process['id']}/steps/{steps[0]['id']}",
        json={"routes": [{"label": "X", "target_step_id": steps[1]["id"]}]},
    )

    assert response.status_code == 401


def test_saidas_em_processo_alheio_retorna_403(client: TestClient, session: Session):
    _author, _sector, process, steps = _setup(client, session)
    intruder = _create_user(session, email="intruso.rotas@ifam.edu.br")

    response = client.patch(
        f"/processes/{process['id']}/steps/{steps[0]['id']}",
        json={"routes": [{"label": "X", "target_step_id": steps[1]["id"]}]},
        headers=_headers(intruder),
    )

    assert response.status_code == 403


# ---------- Integridade ao apagar etapa ----------


def test_apagar_etapa_destino_remove_saidas_que_apontavam_para_ela(
    client: TestClient, session: Session
):
    author, _sector, process, steps = _setup(client, session)
    client.patch(
        f"/processes/{process['id']}/steps/{steps[0]['id']}",
        json={
            "routes": [
                {"label": "Para 2", "target_step_id": steps[1]["id"]},
                {"label": "Para 3", "target_step_id": steps[2]["id"]},
            ]
        },
        headers=_headers(author),
    )

    response = client.delete(
        f"/processes/{process['id']}/steps/{steps[2]['id']}", headers=_headers(author)
    )
    assert response.status_code == 204

    flow = client.get(f"/processes/{process['id']}/flow", headers=_headers(author))
    first = next(s for s in flow.json()["steps"] if s["id"] == steps[0]["id"])
    assert first["routes"] == [{"label": "Para 2", "target_step_id": steps[1]["id"]}]


# ---------- GET /flow ----------


def test_flow_expoe_condicional_e_saidas(client: TestClient, session: Session):
    author, _sector, process, steps = _setup(client, session)
    client.patch(
        f"/processes/{process['id']}/steps/{steps[1]['id']}",
        json={
            "is_conditional": True,
            "routes": [{"label": "Retorno", "target_step_id": steps[0]["id"]}],
        },
        headers=_headers(author),
    )

    flow = client.get(f"/processes/{process['id']}/flow", headers=_headers(author))

    assert flow.status_code == 200
    by_id = {s["id"]: s for s in flow.json()["steps"]}
    assert by_id[steps[1]["id"]]["is_conditional"] is True
    assert by_id[steps[1]["id"]]["routes"] == [
        {"label": "Retorno", "target_step_id": steps[0]["id"]}
    ]
    assert by_id[steps[0]["id"]]["is_conditional"] is False
    assert by_id[steps[0]["id"]]["routes"] == []


# ---------- Proposta de edicao (B-30) ----------


def test_proposta_clona_condicional_e_remapeia_saidas(
    client: TestClient, session: Session
):
    author, _sector, process, steps = _setup(client, session)
    admin = _create_user(session, email="admin.rotas@ifam.edu.br", role=UserRole.ADMIN)
    client.patch(
        f"/processes/{process['id']}/steps/{steps[2]['id']}",
        json={
            "is_conditional": True,
            "routes": [{"label": "Retorno", "target_step_id": steps[0]["id"]}],
        },
        headers=_headers(author),
    )
    _publish(client, process["id"], author, admin)

    proposal = client.post(
        f"/processes/{process['id']}/propose-edit", headers=_headers(author)
    ).json()

    prop_steps = list(
        session.exec(
            select(FlowStep).where(FlowStep.process_id == UUID(proposal["id"]))
        )
    )
    by_origin = {s.cloned_from_step_id: s for s in prop_steps}
    cloned_3 = by_origin[UUID(steps[2]["id"])]
    cloned_1 = by_origin[UUID(steps[0]["id"])]
    assert cloned_3.is_conditional is True
    # O destino aponta para a etapa 1 DA PROPOSTA, nao do original.
    assert cloned_3.routes == [{"label": "Retorno", "target_step_id": str(cloned_1.id)}]


def test_aprovar_proposta_remapeia_saidas_para_ids_do_original(
    client: TestClient, session: Session
):
    """Na proposta: etapa 3 passa a apontar para uma etapa NOVA (4) e para a
    etapa 1 (preservada). Apos aprovar, os destinos usam os ids finais do
    original: o id original da etapa 1 e o id gerado para a etapa 4."""
    author, sector, process, steps = _setup(client, session)
    admin = _create_user(session, email="admin.rotas2@ifam.edu.br", role=UserRole.ADMIN)
    _publish(client, process["id"], author, admin)
    original_id = UUID(process["id"])

    proposal = client.post(
        f"/processes/{process['id']}/propose-edit", headers=_headers(author)
    ).json()
    prop_steps = list(
        session.exec(
            select(FlowStep).where(FlowStep.process_id == UUID(proposal["id"]))
        )
    )
    by_origin = {s.cloned_from_step_id: s for s in prop_steps}
    prop_1 = by_origin[UUID(steps[0]["id"])]
    prop_3 = by_origin[UUID(steps[2]["id"])]

    new_4 = _create_step(
        client, proposal["id"], sector.id, _headers(author), order=4, title="Etapa 4"
    ).json()
    patch = client.patch(
        f"/processes/{proposal['id']}/steps/{prop_3.id}",
        json={
            "is_conditional": True,
            "routes": [
                {"label": "Sim", "target_step_id": new_4["id"]},
                {"label": "Nao", "target_step_id": str(prop_1.id)},
            ],
        },
        headers=_headers(author),
    )
    assert patch.status_code == 200, patch.text

    _publish(client, proposal["id"], author, admin)

    session.expire_all()
    final_steps = list(
        session.exec(select(FlowStep).where(FlowStep.process_id == original_id))
    )
    final_3 = next(s for s in final_steps if s.id == UUID(steps[2]["id"]))
    final_4 = next(s for s in final_steps if s.title == "Etapa 4")
    assert final_3.is_conditional is True
    assert final_3.routes == [
        {"label": "Sim", "target_step_id": str(final_4.id)},
        {"label": "Nao", "target_step_id": steps[0]["id"]},
    ]
