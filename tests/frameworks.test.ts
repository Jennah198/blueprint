import { describe, expect, test } from "vitest";
import { findRoutes } from "@/lib/analyze/routes";
import { extractDataModel } from "@/lib/analyze/schema";
import { parseManifest } from "@/lib/analyze/manifests";
import { fileScore } from "@/lib/github";

// Trimmed copies of the RealWorld ("Conduit") implementations, so each framework is tested on code people really write.
const paths = (files: Record<string, string>) => findRoutes(Object.keys(files), files).map((r) => `${r.method} ${r.path}`).sort();

describe("Spring", () => {
  test("class @RequestMapping prefix + method mappings, bare and with path/value", () => {
    const files = {
      "src/main/java/io/spring/api/ArticlesApi.java": `package io.spring.api;
@RestController
@RequestMapping(path = "/articles")
public class ArticlesApi {
  @PostMapping
  public ResponseEntity createArticle() {}
  @GetMapping(path = "feed")
  public ResponseEntity getFeed() {}
  @GetMapping
  public ResponseEntity getArticles() {}
  // @DeleteMapping("/old") is commented out and must not count
}`,
      "src/main/java/io/spring/api/UsersApi.java": `import static org.springframework.web.bind.annotation.RequestMethod.POST;
@RestController
public class UsersApi {
  @RequestMapping(path = "/users", method = POST)
  public ResponseEntity createUser() {}
  @RequestMapping(path = "/users/login", method = RequestMethod.POST)
  public ResponseEntity userLogin() {}
  @DeleteMapping(value = "/users/{id}")
  public void remove() {}
}`,
      "src/main/java/io/spring/core/Helper.java": `public class Helper { @GetMapping("/not-a-controller") void x() {} }`,
    };
    expect(paths(files)).toEqual([
      "DELETE /users/{id}", "GET /articles", "GET /articles/feed", "POST /articles", "POST /users", "POST /users/login",
    ]);
  });

  test("server.servlet.context-path prefixes every route", () => {
    const files = {
      "src/main/resources/application.properties": "server.servlet.context-path=/api\n",
      "src/main/java/a/TagsApi.java": `@RestController\n@RequestMapping("tags")\nclass TagsApi { @GetMapping List<String> all() {} }`,
    };
    expect(paths(files)).toEqual(["GET /api/tags"]);
  });

  test("JPA @Entity classes become entities with relations", () => {
    const model = extractDataModel({
      "src/main/java/a/Article.java": `@Entity
@Table(name = "articles")
public class Article {
  @Id @GeneratedValue private Long id;
  @Column(nullable = false, unique = true) private String slug;
  private String title;
  @ManyToOne private User author;
  @OneToMany(mappedBy = "article") private List<Comment> comments;
  @Transient private int score;
  private static final long serialVersionUID = 1L;
}`,
    });
    const a = model.entities.find((e) => e.name === "Article")!;
    expect(a.table).toBe("articles");
    expect(a.fields.map((f) => f.name)).toEqual(["id", "slug", "title", "author"]);
    expect(a.fields[0].pk).toBe(true);
    expect(a.fields[1]).toMatchObject({ unique: true, nullable: false });
    expect(model.relations.map((r) => `${r.from}->${r.to}:${r.cardinality}`)).toEqual(["Article->User:many-to-one", "Article->Comment:one-to-many"]);
  });

  test("pom.xml: Spring starters are named by what they do", () => {
    const m = parseManifest("pom.xml", `<project><dependencies>
<dependency><artifactId>spring-boot-starter-web</artifactId></dependency>
<dependency><artifactId>spring-boot-starter-security</artifactId></dependency>
<dependency><artifactId>spring-boot-starter-data-jpa</artifactId></dependency>
<dependency><artifactId>postgresql</artifactId></dependency>
<dependency><artifactId>jjwt-api</artifactId></dependency>
</dependencies></project>`)!;
    expect(m.deps.sort()).toEqual(["jjwt", "jpa", "postgresql", "spring-boot", "spring-security"]);
  });
});

describe("ASP.NET Core", () => {
  test("[Route] on the controller + [HttpGet(...)] on actions, POCO controllers and [controller] tokens", () => {
    const files = {
      "src/Conduit/Features/Articles/ArticlesController.cs": `namespace Conduit.Features.Articles;
[Route("articles")]
public class ArticlesController(IMediator mediator) : Controller
{
    [HttpGet]
    public ValueTask<ArticlesEnvelope> Get([FromQuery] string? tag) => default;
    [HttpGet("feed")]
    [Authorize(AuthenticationSchemes = JwtIssuerOptions.Schemes)]
    public ValueTask<ArticlesEnvelope> GetFeed() => default;
    [HttpDelete("{slug}")]
    public ValueTask Delete(string slug) => default;
}`,
      "src/Conduit/Features/Users/UsersController.cs": `[Route("users")]
public class UsersController(IMediator mediator)
{
    [HttpPost]
    public ValueTask Create() => default;
    [HttpPost("login")]
    public ValueTask Login() => default;
}`,
      "src/Api/Controllers/OrdersController.cs": `[ApiController]
[Route("api/[controller]")]
public class OrdersController : ControllerBase
{
    [HttpGet("{id:int}")] public IActionResult One(int id) => Ok();
    [HttpPost("~/health")] public IActionResult Health() => Ok();
}`,
    };
    expect(paths(files)).toEqual([
      "DELETE /articles/{slug}", "GET /api/Orders/{id}", "GET /articles", "GET /articles/feed", "POST /health", "POST /users", "POST /users/login",
    ]);
  });

  test("minimal APIs with MapGroup", () => {
    const files = { "Program.cs": `var app = builder.Build();\nvar api = app.MapGroup("/api");\napi.MapGet("/todos", () => 1);\napp.MapPost("/login", () => 2);` };
    expect(paths(files)).toEqual(["GET /api/todos", "POST /login"]);
  });

  test("Entity Framework: DbSet<T> names the entities, their classes give the fields", () => {
    const model = extractDataModel({
      "src/Conduit/Infrastructure/ConduitContext.cs": `public class ConduitContext(DbContextOptions options) : DbContext(options)
{
    public DbSet<Article> Articles { get; init; } = null!;
    public DbSet<Person> Persons { get; init; } = null!;
}`,
      "src/Conduit/Domain/Article.cs": `public class Article
{
    [JsonIgnore] public int ArticleId { get; set; }
    public string? Slug { get; set; }
    public Person? Author { get; set; }
    public List<Comment> Comments { get; set; } = new();
}`,
      "src/Conduit/Domain/Person.cs": `public class Person { public int PersonId { get; set; } public string Username { get; set; } = ""; public List<Article> Articles { get; set; } = new(); }`,
    });
    expect(model.entities.map((e) => e.name)).toEqual(["Article", "Person"]);
    const a = model.entities[0];
    expect(a.source).toBe("src/Conduit/Domain/Article.cs");
    expect(a.fields.map((f) => `${f.name}${f.pk ? "*" : ""}${f.nullable ? "?" : ""}`)).toEqual(["ArticleId*", "Slug?", "Comments"]);
    expect(model.relations.map((r) => `${r.from}->${r.to}:${r.cardinality}`)).toEqual(["Article->Person:many-to-one", "Person->Article:one-to-many"]);
  });

  test(".csproj: the Web SDK means ASP.NET Core; packages are read; test projects only count as dev", () => {
    const web = parseManifest("src/Conduit/Conduit.csproj", `<Project Sdk="Microsoft.NET.Sdk.Web"><ItemGroup>
<PackageReference Include="Microsoft.EntityFrameworkCore.Sqlite" /><PackageReference Include="Serilog" Version="3.0.0" />
</ItemGroup></Project>`)!;
    expect(web.ecosystem).toBe("dotnet");
    expect(web.deps.sort()).toEqual(["aspnetcore", "microsoft.entityframeworkcore.sqlite", "serilog"]);
    const t = parseManifest("tests/T.csproj", `<Project Sdk="Microsoft.NET.Sdk"><PackageReference Include="xunit" /></Project>`)!;
    expect(t.deps).toEqual([]);
    expect(t.devDeps).toEqual(["xunit"]);
  });
});

describe("Rails", () => {
  const routes = `Rails.application.routes.draw do
  # resources :ignored  (a comment)
  scope :api, defaults: { format: :json } do
    devise_for :users, controllers: { sessions: :sessions },
                       path_names: { sign_in: :login }

    resource :user, only: [:show, :update]
    resources :profiles, param: :username, only: [:show] do
      resource :follow, only: [:create, :destroy]
    end
    resources :articles, param: :slug, except: [:edit, :new] do
      resource :favorite, only: [:create, :destroy]
      resources :comments, only: [:create, :index, :destroy]
      get :feed, on: :collection
    end
    resources :tags, only: [:index]
  end
  root to: "home#index"
end`;

  test("scope, resource(s) with only/except/param, nesting, on: :collection and devise_for", () => {
    const files = { "config/routes.rb": routes, "app/models/user.rb": "class User < ApplicationRecord\n  devise :database_authenticatable, :registerable,\n         :validatable\nend\n" };
    expect(paths(files)).toEqual([
      "DELETE /api/articles/:article_slug/comments/:id",
      "DELETE /api/articles/:article_slug/favorite",
      "DELETE /api/articles/:slug",
      "DELETE /api/profiles/:profile_username/follow",
      "DELETE /api/users",
      "DELETE /api/users/sign_out",
      "GET /",
      "GET /api/articles",
      "GET /api/articles/:article_slug/comments",
      "GET /api/articles/:slug",
      "GET /api/articles/feed",
      "GET /api/profiles/:username",
      "GET /api/tags",
      "GET /api/user",
      "PATCH /api/articles/:slug",
      "PATCH /api/user",
      "PATCH /api/users",
      "POST /api/articles",
      "POST /api/articles/:article_slug/comments",
      "POST /api/articles/:article_slug/favorite",
      "POST /api/profiles/:profile_username/follow",
      "POST /api/users",
      "POST /api/users/login",
      "PUT /api/articles/:slug",
      "PUT /api/user",
      "PUT /api/users",
    ]);
  });

  test("devise routes are left out when the model wasn't read, instead of guessed", () => {
    expect(paths({ "config/routes.rb": routes }).filter((p) => p.includes("/users"))).toEqual([]);
  });

  test("namespace, member blocks and explicit verb routes", () => {
    const files = { "config/routes.rb": `Rails.application.routes.draw do
  namespace :admin do
    resources :posts, only: [:index] do
      member do
        post :publish
      end
    end
  end
  get "/health", to: "health#show"
  match "search", to: "search#run", via: [:get, :post]
end` };
    expect(paths(files)).toEqual(["GET /admin/posts", "GET /health", "GET /search", "POST /admin/posts/:id/publish", "POST /search"]);
  });

  test("db/schema.rb create_table, references and add_foreign_key", () => {
    const model = extractDataModel({
      "db/schema.rb": `ActiveRecord::Schema.define(version: 2016_08_11) do
  create_table "articles", force: :cascade do |t|
    t.string "title", null: false
    t.string "slug"
    t.integer "user_id"
    t.timestamps
    t.index ["slug"], name: "index_articles_on_slug", unique: true
  end
  create_table "comments" do |t|
    t.text "body"
    t.references "article", foreign_key: true
  end
  add_foreign_key "articles", "users"
end`,
    });
    expect(model.entities.map((e) => e.name)).toEqual(["articles", "comments"]);
    expect(model.entities[0].fields.map((f) => f.name)).toEqual(["id", "title", "slug", "user_id", "created_at", "updated_at"]);
    expect(model.entities[0].fields.find((f) => f.name === "title")!.nullable).toBe(false);
    expect(model.entities[0].fields.find((f) => f.name === "user_id")!.fk).toBe("users");
    expect(model.relations.map((r) => `${r.from}.${r.label}->${r.to}`).sort()).toEqual(["articles.user_id->users", "comments.article_id->articles"]);
  });
});

describe("Laravel", () => {
  test("routes/api.php: /api prefix, groups, match, resource with only/except, apiResource", () => {
    const files = {
      "routes/api.php": `<?php
use Illuminate\\Support\\Facades\\Route;
// Route::get('commented-out', 'X@y');
Route::group(['namespace' => 'Api'], function () {
    Route::post('users/login', 'AuthController@login');
    Route::match(['put', 'patch'], 'user', 'UserController@update');
    Route::get('profiles/{user}', 'ProfileController@show');
    Route::resource('articles', 'ArticleController', [
        'except' => ['create', 'edit']
    ]);
    Route::resource('articles/{article}/comments', 'CommentController', [
        'only' => ['index', 'store', 'destroy']
    ]);
});
Route::prefix('v2')->middleware(['auth:sanctum'])->group(function () {
    Route::apiResource('tags', TagController::class)->only(['index', 'show']);
});`,
    };
    expect(paths(files)).toEqual([
      "DELETE /api/articles/{article}",
      "DELETE /api/articles/{article}/comments/{comment}",
      "GET /api/articles",
      "GET /api/articles/{article}",
      "GET /api/articles/{article}/comments",
      "GET /api/profiles/{user}",
      "GET /api/v2/tags",
      "GET /api/v2/tags/{tag}",
      "PATCH /api/articles/{article}",
      "PATCH /api/user",
      "POST /api/articles",
      "POST /api/articles/{article}/comments",
      "POST /api/users/login",
      "PUT /api/articles/{article}",
      "PUT /api/user",
    ]);
  });

  test("routes/web.php has no prefix; nested group prefixes add up", () => {
    const files = { "routes/web.php": `<?php
Route::get('/', fn () => view('welcome'));
Route::group(['prefix' => 'admin', 'middleware' => ['auth']], function () {
    Route::group(['prefix' => 'users'], function () { Route::delete('{id}', 'U@d'); });
});` };
    expect(paths(files)).toEqual(["DELETE /admin/users/{id}", "GET /"]);
  });

  test("migrations: Schema::create, foreignId()->constrained() and ->foreign()->on()", () => {
    const model = extractDataModel({
      "database/migrations/2014_10_12_000000_create_users_table.php": `<?php
return new class extends Migration {
    public function up(): void {
        Schema::create('users', function (Blueprint $table) {
            $table->id();
            $table->string('email')->unique();
            $table->string('bio')->nullable();
            $table->rememberToken();
            $table->timestamps();
        });
    }
};`,
      "database/migrations/2017_04_25_create_articles_table.php": `<?php
class CreateArticlesTable extends Migration {
    public function up() {
        Schema::create('articles', function (Blueprint $table) {
            $table->increments('id');
            $table->unsignedInteger('user_id');
            $table->foreignId('category_id')->constrained();
            $table->string('title');
            $table->foreign('user_id')->references('id')->on('users')->onDelete('cascade');
        });
    }
}`,
    });
    expect(model.entities.map((e) => e.name)).toEqual(["users", "articles"]);
    expect(model.entities[0].fields.map((f) => `${f.name}${f.pk ? "*" : ""}${f.unique ? "!" : ""}${f.nullable ? "?" : ""}`))
      .toEqual(["id*", "email!", "bio?", "remember_token?", "created_at", "updated_at"]);
    const art = model.entities[1];
    expect(art.fields.find((f) => f.name === "user_id")!.fk).toBe("users");
    expect(art.fields.find((f) => f.name === "category_id")!.fk).toBe("categories");
  });
});

test("the file picker reads the files these frameworks keep their routes and models in", () => {
  const plain = fileScore("src/Conduit/Features/Misc/Helpers.cs");
  for (const p of ["src/Conduit/Features/Articles/ArticlesController.cs", "src/Conduit/Conduit.csproj", "src/Conduit/Infrastructure/ConduitContext.cs",
    "src/main/java/io/spring/api/ArticlesApi.java", "config/routes.rb", "db/schema.rb", "routes/api.php"]) {
    expect(fileScore(p), p).toBeGreaterThan(plain + 30);
  }
});

describe("NestJS", () => {
  test("@Controller prefix, method decorators, setGlobalPrefix, an empty @Controller() and object form", () => {
    const files = {
      "src/main.ts": "async function bootstrap() {\n  const app = await NestFactory.create(AppModule);\n  app.setGlobalPrefix('api');\n}",
      "src/article/article.controller.ts": `@ApiTags('articles')
@Controller('articles')
export class ArticleController {
  @Get()
  async findAll(@Query() query): Promise<ArticlesRO> {}
  @Get('feed')
  async getFeed() {}
  @Delete(':slug/comments/:id')
  async deleteComment(@Param() params) {}
  // @Get('old') is commented out
}`,
      "src/user/user.controller.ts": `@Controller()
export class UserController {
  @UsePipes(new ValidationPipe())
  @Post('users/login')
  async login(@Body('user') dto: LoginUserDto) {}
}`,
      "src/cats/cats.controller.ts": `@Controller({ path: 'cats', version: '1' })\nexport class CatsController { @Get(':id') one() {} }`,
      "src/tag/tag.controller.spec.ts": `@Controller('tests') class X { @Get() a() {} }`,
    };
    expect(paths(files)).toEqual(["DELETE /api/articles/:slug/comments/:id", "GET /api/articles", "GET /api/articles/feed", "GET /api/cats/:id", "POST /api/users/login"]);
  });

  test("TypeORM: @Entity classes, columns, relations; methods and validators aren't fields", () => {
    const model = extractDataModel({
      "src/article/article.entity.ts": `import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, OneToMany, BeforeUpdate } from 'typeorm';
@Entity('article')
export class ArticleEntity {
  @PrimaryGeneratedColumn()
  id: number;
  @Column({ unique: true })
  slug: string;
  @Column({ type: 'timestamp', default: () => "CURRENT_TIMESTAMP"})
  created: Date;
  @Column({ nullable: true })
  subtitle: string | null;
  @BeforeUpdate()
  updateTimestamp() { this.updated = new Date; }
  @ManyToOne(type => UserEntity, user => user.articles)
  author: UserEntity;
  @OneToMany(() => Comment, comment => comment.article, {eager: true})
  comments: Comment[];
}`,
      "src/user/user.entity.ts": `import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';
@Entity('user')
export class UserEntity {
  @PrimaryGeneratedColumn() id: number;
  @Column()
  @IsEmail()
  email: string;
}`,
    });
    const a = model.entities.find((e) => e.name === "ArticleEntity")!;
    expect(a.table).toBe("article");
    expect(a.fields.map((f) => `${f.name}${f.pk ? "*" : ""}${f.unique ? "!" : ""}${f.nullable ? "?" : ""}${f.fk ? ">" + f.fk : ""}`))
      .toEqual(["id*", "slug!", "created", "subtitle?", "author?>UserEntity"]);
    expect(model.entities.find((e) => e.name === "UserEntity")!.fields.map((f) => f.name)).toEqual(["id", "email"]);
    expect(model.relations.map((r) => `${r.from}->${r.to}:${r.cardinality}`)).toContain("ArticleEntity->UserEntity:many-to-one");
  });
});

describe("Drizzle and Sequelize", () => {
  test("Drizzle: pg/mysql/sqlite tables, calls with options, references() to another table", () => {
    const model = extractDataModel({
      "db/schema.ts": `import { mysqlTable, serial, varchar, int } from "drizzle-orm/mysql-core";
export const stores = mysqlTable(
  "stores",
  {
    id: serial("id").primaryKey(),
    name: varchar("store_name", { length: 40 }).notNull().unique(),
    slug: varchar("slug", { length: 50 }),
  },
  (table) => ({ nameIdx: uniqueIndex("n").on(table.name) })
);
export const products = mysqlTable("products", {
  id: serial("id").primaryKey(),
  storeId: int("store_id").references(() => stores.id),
});`,
    });
    expect(model.entities.map((e) => `${e.name}:${e.fields.map((f) => `${f.name}${f.pk ? "*" : ""}${f.unique ? "!" : ""}${f.nullable ? "?" : ""}${f.fk ? ">" + f.fk : ""}`).join(",")}`))
      .toEqual(["stores:id*,name!,slug?", "products:id*,storeId?>stores"]);
    expect(model.relations).toEqual([{ from: "products", to: "stores", label: "storeId", cardinality: "many-to-one" }]);
  });

  test("Sequelize: define() with comments between fields, Model.init, and associations in another file", () => {
    const model = extractDataModel({
      "sequelize/models/instrument.model.js": `const { DataTypes } = require('sequelize');
module.exports = (sequelize) => {
  sequelize.define('instrument', {
    // The following specification of the 'id' attribute could be omitted
    // since it is the default.
    id: { allowNull: false, autoIncrement: true, primaryKey: true, type: DataTypes.INTEGER },
    type: { allowNull: false, type: DataTypes.STRING },
    // type: { allowNull: false, type: DataTypes.STRING, validate: { isIn: [['string', 'wind']] } },
    purchaseDate: { allowNull: false, type: DataTypes.DATE },
  });
};`,
      "models/orchestra.js": `const { Model, DataTypes } = require('sequelize');
class orchestra extends Model {}
orchestra.init({ name: { type: DataTypes.STRING, unique: true } }, { sequelize, tableName: 'orchestras' });`,
      "sequelize/extra-setup.js": "function applyExtraSetup(sequelize) {\n  const { instrument, orchestra } = sequelize.models;\n  orchestra.hasMany(instrument);\n  instrument.belongsTo(orchestra);\n}",
    });
    expect(model.entities.map((e) => `${e.name}:${e.fields.map((f) => `${f.name}${f.pk ? "*" : ""}${f.unique ? "!" : ""}`).join(",")}`))
      .toEqual(["orchestra:id*,name!", "instrument:id*,type,purchaseDate"]);
    expect(model.entities[0].table).toBe("orchestras");
    expect(model.relations.map((r) => `${r.from}->${r.to}:${r.cardinality}`).sort()).toEqual(["instrument->orchestra:many-to-one", "orchestra->instrument:one-to-many"]);
  });
});

test("Next.js intercepting routes aren't listed as extra pages", () => {
  const files = { "app/(shop)/products/@modal/(..)quickview/[id]/page.tsx": "export default function P() {}", "app/(shop)/quickview/[id]/page.tsx": "export default function P() {}", "app/feed/(.)photo/[id]/page.tsx": "x" };
  expect(paths(files)).toEqual(["PAGE /quickview/:id"]);
});

describe("frontend routers", () => {
  const pages = (files: Record<string, string>) => findRoutes(Object.keys(files), files).filter((r) => r.kind === "page").map((r) => r.path);

  test("React Router 5 and 6 JSX, with nesting, index routes and a catch-all left out", () => {
    expect(pages({ "src/components/App.js": `<Switch>
  <Route exact path="/" component={Home}/>
  <Route path="/editor/:slug" component={Editor} />
  <Route path="/@:username/favorites" component={ProfileFavorites} />
</Switch>` })).toEqual(["/", "/editor/:slug", "/@:username/favorites"]);
    expect(pages({ "src/App.tsx": `<Routes>
  <Route path="/" element={<Layout />}>
    <Route index element={<Home />} />
    <Route path="settings" element={<Settings />} />
    <Route path="article/:slug" element={<Article />}>
      <Route path="comments" element={<Comments />} />
    </Route>
  </Route>
  <Route path="*" element={<NotFound />} />
</Routes>` })).toEqual(["/", "/settings", "/article/:slug", "/article/:slug/comments"]);
  });

  test("route objects: createBrowserRouter, Vue Router (redirects left out), Angular with lazy children", () => {
    expect(pages({ "src/main.tsx": `const router = createBrowserRouter([{ path: "/", element: <Root />, children: [{ index: true, element: <Home /> }, { path: "team/:id", element: <Team /> }] }]);` }))
      .toEqual(["/", "/team/:id"]);
    expect(pages({ "src/router/index.js": `const router = createRouter({ history: createWebHistory(), routes: [
  { name: "home", path: "/", component: () => import("@/views/Home") },
  { path: "/old", redirect: "/" },
  { path: "/profile/:username", component: Profile, children: [{ path: "favorites", component: Favs }] },
] });` })).toEqual(["/", "/profile/:username", "/profile/:username/favorites"]);
    expect(pages({
      "src/app/app.routes.ts": `export const routes: Routes = [
  { path: '', component: HomeComponent },
  { path: 'profile', loadChildren: () => import('./features/profile/profile.routes') },
  { path: '**', redirectTo: '' },
];`,
      "src/app/features/profile/profile.routes.ts": `const routes: Routes = [{ path: '', children: [{ path: ':username', component: ProfileComponent, children: [{ path: 'favorites', loadComponent: () => import('./fav') }] }] }];\nexport default routes;`,
    })).toEqual(["/", "/profile", "/profile/:username", "/profile/:username/favorites"]);
  });

  test("file-based: SvelteKit, Nuxt, Remix (only when it's a Remix app) and TanStack Router", () => {
    expect(pages({ "src/routes/+page.svelte": "", "src/routes/(app)/profile/@[user]/+page.svelte": "", "src/routes/article/[slug]/+page.svelte": "", "src/routes/api/+server.ts": "" }))
      .toEqual(["/", "/profile/@:user", "/article/:slug"]);
    expect(pages({ "pages/index.vue": "", "pages/users/[id].vue": "", "pages/blog/[...slug].vue": "", "components/pages/Card.vue": "" }))
      .toEqual(["/", "/users/:id", "/blog/:slug*"]);
    const remix = { "package.json": '{"dependencies":{"@remix-run/react":"2"}}', "app/routes/_index.tsx": "", "app/routes/notes.$noteId.tsx": "", "app/routes/notes._index.tsx": "", "app/routes/notes.tsx": "", "app/root.tsx": "" };
    expect(pages(remix)).toEqual(["/", "/notes/:noteId", "/notes"]);
    expect(pages({ "package.json": '{"dependencies":{"express":"4"}}', "app/routes/users.ts": "router.get('/x')" })).toEqual([]);
    expect(pages({ "src/routes/posts.$postId.tsx": "export const Route = createFileRoute('/posts/$postId')({ component: Post })" })).toEqual(["/posts/:postId"]);
  });

  test("component files under pages/ aren't Next.js pages unless it's a Next.js app", () => {
    const files = { "package.json": '{"dependencies":{"@angular/core":"19"}}', "src/app/features/article/pages/article/article.component.ts": "export default class ArticleComponent {}" };
    expect(pages(files)).toEqual([]);
  });
});

describe("Go", () => {
  test("a route group handed to another function keeps its prefix; test files and trailing slashes don't add routes", () => {
    const files = {
      "hello.go": `func main() {
	r := gin.Default()
	v1 := r.Group("/api")
	users.UsersRegister(v1.Group("/users"))
	profiles := v1.Group("/profiles")
	users.ProfileRegister(profiles)
	articles.ArticlesRegister(v1.Group("/articles"))
}`,
      "users/routers.go": `package users
func UsersRegister(router *gin.RouterGroup) {
	router.POST("", UsersRegistration)
	router.POST("/login", UsersLogin)
}
func ProfileRegister(router *gin.RouterGroup) {
	router.POST("/:username/follow", ProfileFollow)
}`,
      "articles/routers.go": `package articles
func ArticlesRegister(router *gin.RouterGroup) {
	router.GET("/feed", ArticleFeed)
	router.POST("", ArticleCreate)
	router.POST("/", ArticleCreate)
}`,
      "users/unit_test.go": `func TestX(t *testing.T) { r := gin.New(); r.GET("/test", nil) }`,
    };
    expect(paths(files)).toEqual(["GET /api/articles/feed", "POST /api/articles", "POST /api/profiles/:username/follow", "POST /api/users", "POST /api/users/login"]);
  });

  test("GORM: gorm.Model, tags, relations, XxxID foreign keys and an embedded base struct", () => {
    const model = extractDataModel({
      "models/models.go": 'package models\nimport "github.com/jinzhu/gorm"\ntype Model struct {\n\tID int `gorm:"primary_key" json:"id"`\n\tCreatedOn int `json:"created_on"`\n}',
      "models/tag.go": 'package models\nimport "github.com/jinzhu/gorm"\ntype Tag struct {\n\tModel\n\n\tName string `json:"name"`\n}',
      "articles/models.go": `package articles
import "gorm.io/gorm"
type ArticleModel struct {
	gorm.Model
	Slug     string \`gorm:"uniqueIndex"\`
	Author   UserModel
	AuthorID uint
	Tags     []TagModel \`gorm:"many2many:article_tags;"\`
	Secret   string \`gorm:"-"\`
}
type UserModel struct {
	gorm.Model
	Bio *string
}
type TagModel struct {
	gorm.Model
	Tag string \`gorm:"uniqueIndex"\`
}
type ArticleSerializer struct { C *gin.Context }`,
      "docs/sql/blog.sql": "CREATE TABLE `blog_tag` (`id` int NOT NULL, `name` varchar(100), PRIMARY KEY (`id`));",
    });
    expect(model.entities.map((e) => e.name).sort()).toEqual(["ArticleModel", "Tag", "TagModel", "UserModel"]);
    expect(model.entities.filter((e) => e.table === "blog_tag")).toHaveLength(1); // the SQL dump's name is kept on the model
    const a = model.entities.find((e) => e.name === "ArticleModel")!;
    expect(a.fields.map((f) => `${f.name}${f.pk ? "*" : ""}${f.unique ? "!" : ""}${f.fk ? ">" + f.fk : ""}`)).toEqual(["ID*", "CreatedAt", "UpdatedAt", "DeletedAt", "Slug!", "AuthorID>UserModel"]);
    expect(model.entities.find((e) => e.name === "UserModel")!.fields.find((f) => f.name === "Bio")!.nullable).toBe(true);
    expect(model.entities.find((e) => e.name === "Tag")!.fields.map((f) => f.name)).toEqual(["ID", "CreatedOn", "Name"]);
    expect(model.relations.map((r) => `${r.from}->${r.to}:${r.cardinality}`)).toEqual(["ArticleModel->UserModel:many-to-one", "ArticleModel->TagModel:many-to-many"]);
  });
});
