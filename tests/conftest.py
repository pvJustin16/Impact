import pytest

import app as impact
from seed import SAMPLE_PASSWORD, fill
from store import connect


@pytest.fixture
def app(tmp_path):
    """The real app with a fresh copy of the sample data."""
    path = tmp_path / "test.db"
    made = impact.create_app({"DATABASE": str(path), "TESTING": True})
    db = connect(path)
    fill(db)
    db.commit()
    db.close()
    return made


@pytest.fixture
def db(app):
    db = connect(app.config["DATABASE"])
    yield db
    db.close()


@pytest.fixture
def sign_in(app):
    def as_person(name):
        client = app.test_client()
        assert client.post("/api/login", json={"email": f"{name}@example.org", "password": SAMPLE_PASSWORD}).status_code == 200
        return client
    return as_person
