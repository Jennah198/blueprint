import { describe, expect, test } from "vitest";
import { findRoutes, joinPath } from "@/lib/analyze/routes";

const paths = (files: Record<string, string>) => findRoutes(Object.keys(files), files).map((r) => `${r.method} ${r.path}`).sort();

describe("router prefixes", () => {
  test("FastAPI: router prefix, include_router prefix and a settings constant are combined", () => {
    const files = {
      "backend/app/core/config.py": 'class Settings(BaseSettings):\n    API_V1_STR: str = "/api/v1"\n',
      "backend/app/main.py": "from app.api.main import api_router\nfrom app.core.config import settings\napp = FastAPI()\napp.include_router(api_router, prefix=settings.API_V1_STR)\n",
      "backend/app/api/main.py": "from app.api.routes import items, login\napi_router = APIRouter()\napi_router.include_router(login.router)\napi_router.include_router(items.router)\n",
      "backend/app/api/routes/items.py": 'router = APIRouter(prefix="/items", tags=["items"])\n@router.get("/")\ndef a(): ...\n@router.delete("/{id}")\ndef b(): ...\n',
      "backend/app/api/routes/login.py": 'router = APIRouter(tags=["login"])\n@router.post("/login/access-token")\ndef c(): ...\n',
    };
    expect(paths(files)).toEqual(["DELETE /api/v1/items/{id}", "GET /api/v1/items/", "POST /api/v1/login/access-token"]);
    const r = findRoutes(Object.keys(files), files).find((x) => x.method === "DELETE")!;
    expect(r.declared).toBe("/{id}");
  });
  test("Flask blueprints with url_prefix", () => {
    const files = {
      "app/__init__.py": "from .auth import bp as auth_bp\napp = Flask(__name__)\napp.register_blueprint(auth_bp, url_prefix='/auth')\n",
      "app/auth.py": "bp = Blueprint('auth', __name__)\n@bp.route('/login', methods=['POST'])\ndef login(): ...\n",
    };
    expect(paths(files)).toEqual(["POST /auth/login"]);
  });
  test("a blueprint created in one file and used in another", () => {
    const files = {
      "app/__init__.py": "def create_app():\n    app = Flask(__name__)\n    from app.api import bp as api_bp\n    app.register_blueprint(api_bp, url_prefix='/api')\n",
      "app/api/__init__.py": "from flask import Blueprint\nbp = Blueprint('api', __name__)\nfrom app.api import users\n",
      "app/api/users.py": "from app.api import bp\n@bp.route('/users/<int:id>', methods=['GET'])\ndef get_user(id): ...\n",
    };
    expect(paths(files)).toEqual(["GET /api/users/<int:id>"]);
  });
  test("a blueprint whose __init__.py wasn't downloaded is still followed through the tree", () => {
    const files = {
      "app/__init__.py": "def create_app():\n    from app.auth import bp as auth_bp\n    app.register_blueprint(auth_bp, url_prefix='/auth')\n",
      "app/auth/routes.py": "from app.auth import bp\n@bp.route('/login', methods=['GET', 'POST'])\ndef login(): ...\n",
    };
    const r = findRoutes([...Object.keys(files), "app/auth/__init__.py"], files);
    expect(r.map((x) => `${x.method} ${x.path}`)).toEqual(["GET,POST /auth/login"]);
  });
  test("Express: app.use mounts, through require and import", () => {
    const files = {
      "server/index.js": "const users = require('./routes/users');\nimport posts from './routes/posts.js';\napp.use('/api/users', users);\napp.use('/api/posts', posts);\napp.get('/health', h);\n",
      "server/routes/users.js": "router.get('/', list);\nrouter.post('/:id/follow', follow);\n",
      "server/routes/posts.js": "postsRouter.get('/:id', show);\n",
    };
    expect(paths(files)).toEqual(["GET /api/posts/:id", "GET /api/users/", "GET /health", "POST /api/users/:id/follow"]);
  });
  test("unmounted routers and unknown prefixes leave paths as declared", () => {
    expect(paths({ "a.py": 'router = APIRouter(prefix=get_prefix())\n@router.get("/x")\ndef x(): ...\n' })).toEqual(["GET /x"]);
  });
  test("path joining", () => {
    expect(joinPath("/items", "/")).toBe("/items/");
    expect(joinPath("/api/v1/", "/items")).toBe("/api/v1/items");
    expect(joinPath("", "/x")).toBe("/x");
  });
});

test("Express: a prefixed router that chains imported controllers", () => {
  const files = {
    "src/app/routes/routes.ts": "import articles from './article/article.controller';\nimport auth from './auth/auth.controller';\nconst api = Router()\n  .use(articles)\n  .use(auth);\n\nexport default Router().use('/api', api);\n",
    "src/app/routes/article/article.controller.ts": "router.get(\n  '/articles/feed', h);\nrouter.post('/articles', h);\n",
    "src/app/routes/auth/auth.controller.ts": "router.post('/users/login', h);\n",
  };
  expect(paths(files)).toEqual(["GET /api/articles/feed", "POST /api/articles", "POST /api/users/login"]);
});

test("Go route groups, nested", () => {
  const files = { "routers/router.go": 'r.POST("/auth", a)\napiv1 := r.Group("/api/v1")\n{\n\tapiv1.GET("/tags", t)\n\tadmin := apiv1.Group("/admin")\n\tadmin.DELETE("/users/:id", d)\n}\n' };
  expect(paths(files)).toEqual(["DELETE /api/v1/admin/users/:id", "GET /api/v1/tags", "POST /auth"]);
});
