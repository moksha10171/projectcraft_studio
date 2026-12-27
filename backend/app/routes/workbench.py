"""Project-first API. Portable exports contain domain data, never credentials."""
import json
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import ExperimentProject, ExperimentPatch, ExperimentRun, Workspace
from app.config import PROJECTS_DIR
from app.db import repo
from app.domain.project import Name, Source, Contract, ProjectContent, SaveProject, ProposedFiles, Diagnostic, Dependency, Circuit, BOARDS
from app.routes.projects import _get_projects
from app.routes.studio import get_db
from app.services.experiments import get_project, save_project, create_project, propose_files, decide_patch, step_history, delete_project
from app.services.builds import build_project
from app import access
from app.db.engine import SessionLocal
from app.limits import limit, one_build


def own_project(request: Request) -> None:
    """Every route under /projects/{project_id}: on a public site only the browser that made the project gets past this."""
    project_id = request.path_params.get('project_id')
    owner = access.owner_of(request)
    if project_id is None or owner is None:
        return
    with SessionLocal() as db:
        access.require(db, project_id, owner)


router = APIRouter(prefix='/workbench', tags=['workbench'], dependencies=[Depends(own_project)])


def owned(db: Session, request: Request, project):
    """Records the new project as this browser's, and returns it."""
    access.claim(db, project.id, access.owner_of(request))
    return project


def room(request: Request, db: Session = Depends(get_db)) -> None:
    access.check_room(db, access.owner_of(request))


class NewProject(Contract):
    name: Name
    boardId: Literal['uno', 'nano', 'mega', 'pi4'] = 'uno'
    template: Literal['blink', 'button', 'dimmer', 'servo', 'buzzer', 'empty'] = 'blink'


class RevisionBody(Contract):
    revision: int = Field(ge=1)


class UndoBody(Contract):
    baseRevision: int = Field(ge=1)


class SignalEvent(Contract):
    timeUs: float = Field(ge=0, allow_inf_nan=False)
    pin: str | None = Field(default=None, pattern=r'^(D(?:[0-9]|1[0-3])|A[0-5]|GPIO(?:[0-9]|1[0-9]|2[0-7]))$')
    value: Literal[0, 1] | None = None
    # Analog input stimulus applied to A0-A5, in volts. Digital levels use `value`; UART text the program sent
    # uses `serial`, and text the user typed to it uses `rx`.
    volts: float | None = Field(default=None, ge=0, le=5, allow_inf_nan=False)
    serial: str | None = Field(default=None, max_length=1000)
    rx: str | None = Field(default=None, max_length=1000)

    @model_validator(mode='after')
    def one_kind_of_event(self):
        if self.rx is not None and any(value is not None for value in (self.pin, self.value, self.volts, self.serial)):
            raise ValueError('Typed serial input is an event of its own')
        if self.volts is not None and (not (self.pin or '').startswith('A') or self.value is not None or self.serial is not None):
            raise ValueError('An analog stimulus needs an A0-A5 pin and no digital value or serial text')
        return self


class ImportedRun(BaseModel):
    # Local build records carry additional metadata; never import executable artifacts.
    model_config = ConfigDict(extra='ignore')
    id: str = Field(default='', max_length=100)
    origin: str = Field(default='imported', max_length=100)
    referenceOrigin: str | None = Field(default=None, max_length=100)
    referenceRunId: str | None = Field(default=None, max_length=100)
    buildId: str | None = Field(default=None, max_length=100)
    artifactHash: str | None = Field(default=None, max_length=128)
    dependencies: list[Dependency] = Field(default_factory=list, max_length=100)
    sourceHash: str = Field(default='', max_length=128)
    sourceRevision: int = Field(default=1, ge=1)
    boardId: Literal['uno', 'nano', 'mega', 'pi4'] = 'uno'
    engine: str = Field(default='unknown', max_length=100)
    engineVersion: str | None = Field(default=None, max_length=100)
    status: str = Field(default='recorded', max_length=50)
    startedAt: str = Field(default='', max_length=100)
    output: str = Field(default='', max_length=500_000)
    diagnostics: list[Diagnostic] = Field(default_factory=list, max_length=1000)
    toolchain: dict = Field(default_factory=dict)
    durationMs: float = Field(default=0, ge=0, allow_inf_nan=False)
    dropped: int = Field(default=0, ge=0)
    trace: list[SignalEvent] = Field(default_factory=list, max_length=10_000)

    @model_validator(mode='after')
    def ordered_trace(self):
        times = [event.timeUs for event in self.trace]
        if times != sorted(times) or any(t > self.durationMs * 1000 for t in times):
            raise ValueError('Imported trace must be ordered within its recording duration')
        return self


class Bundle(Contract):
    format: Literal['projectcraft-experiment'] = 'projectcraft-experiment'
    schemaVersion: Literal[1] = 1
    project: ProjectContent
    runs: list[ImportedRun] = Field(default_factory=list, max_length=20)


@router.get('/setup')
async def setup():
    """What this machine can build and run, with the command that fixes each gap. Asks arduino-cli, so it can take seconds."""
    import shutil
    from app.services import sandbox
    from app.services.builds import toolchain_info
    from app.services.setup_check import setup_report
    return setup_report(await toolchain_info(), sandbox.mode(), cli_found=shutil.which('arduino-cli') is not None)


@router.get('/boards')
def boards():
    # Static data: Studio waits for this to start, so it must not wait for the compiler.
    # publicSite tells Studio that projects are private to this browser and custom AI addresses are off.
    return {'boards': [{'id': key, **value} for key, value in BOARDS.items()], 'publicSite': access.public_site()}


SERVO_SKETCH = """// Servo control: the potentiometer on A0 sets the angle of a servo on D9.
#include <Servo.h>

const int POT_PIN = A0;
const int SERVO_PIN = 9;
Servo arm;

void setup() {
  arm.attach(SERVO_PIN);  // Pulses repeat every 20 ms; 544-2400 us mean 0-180 degrees.
  Serial.begin(9600);
}

void loop() {
  int angle = map(analogRead(POT_PIN), 0, 1023, 0, 180);
  arm.write(angle);
  Serial.print("angle=");
  Serial.println(angle);
  delay(100);
}
"""
BUZZER_SKETCH = """// Melody on a passive buzzer: tone() makes a square wave at the note's frequency on D8.
const int BUZZER_PIN = 8;
const int NOTES[] = {262, 330, 392, 523};  // C4, E4, G4, C5 in hertz

void setup() {
  Serial.begin(9600);
}

void loop() {
  for (int i = 0; i < 4; i++) {
    tone(BUZZER_PIN, NOTES[i], 300);
    Serial.print("tone=");
    Serial.println(NOTES[i]);
    delay(400);
  }
  delay(600);
}
"""
PI_SERVO = """from time import sleep
from gpiozero import AngularServo

# Servo signal on GPIO18; power the servo from 5V and share ground.
servo = AngularServo(18, min_angle=0, max_angle=180,
                     min_pulse_width=0.000544, max_pulse_width=0.0024)

while True:
    for angle in (0, 90, 180, 90):
        servo.angle = angle
        print("angle=", angle)
        sleep(1)
"""
PI_BUZZER = """from time import sleep
from gpiozero import TonalBuzzer

# Passive buzzer between GPIO18 and GND.
buzzer = TonalBuzzer(18)

while True:
    for note in ("A4", "C5", "E5", "A5"):
        buzzer.play(note)
        print("note=", note)
        sleep(0.4)
        buzzer.stop()
        sleep(0.1)
    sleep(0.5)
"""
DIMMER_SKETCH = '''// Analog dimmer: a potentiometer on A0 sets the brightness of an LED on D9.
// D9 is a PWM pin, so analogWrite() switches it on and off hundreds of times per second.
const int POT_PIN = A0;
const int LED_PIN = 9;

void setup() {
  pinMode(LED_PIN, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int raw = analogRead(POT_PIN);         // 0..1023 for 0..5 V
  int duty = map(raw, 0, 1023, 0, 255);  // analogWrite takes 0..255
  analogWrite(LED_PIN, duty);
  Serial.print("raw=");
  Serial.print(raw);
  Serial.print(" duty=");
  Serial.println(duty);
  delay(250);
}
'''


PI_BLINK = """from signal import pause
from gpiozero import LED

# GPIO17 -> 330 ohm resistor -> LED -> GND
with LED(17) as led:
    led.blink(on_time=1, off_time=1)
    print("LED blinking on GPIO17")
    pause()
"""
PI_BUTTON = """from signal import pause
from gpiozero import LED, Button

led = LED(17)       # GPIO17 -> 330 ohm resistor -> LED -> GND
button = Button(2)  # Pull-up input: pressing the button connects GPIO2 to GND

button.when_pressed = led.on
button.when_released = led.off
print("Hold the button to light the LED")
pause()
"""


SERVO_PART = {'id': 'servo1', 'kind': 'servo', 'label': 'Servo', 'value': 'SG90', 'x': 480, 'y': 260}
BUZZER_PART = {'id': 'buzzer1', 'kind': 'buzzer', 'label': 'Passive Buzzer', 'x': 480, 'y': 180}


def servo_nets(signal: str, *, ground: list[str] | None = None, supply: list[str] | None = None) -> list[dict]:
    return [{'id': 'supply', 'label': '5V', 'terminals': ['board:5V', 'servo1:VCC', *(supply or [])]},
            {'id': 'ground', 'label': 'Ground', 'terminals': ['board:GND', 'servo1:GND', *(ground or [])]},
            {'id': 'signal', 'label': f'{signal} / Servo Signal', 'terminals': [f'board:{signal}', 'servo1:SIG']}]


def buzzer_nets(signal: str) -> list[dict]:
    return [{'id': 'signal', 'label': f'{signal} / Buzzer', 'terminals': [f'board:{signal}', 'buzzer1:+']},
            {'id': 'ground', 'label': 'Ground', 'terminals': ['board:GND', 'buzzer1:-']}]


def pi_template(body: NewProject):
    led_parts = [{'id': 'r1', 'kind': 'resistor', 'label': 'Resistor', 'value': '330 Ω', 'x': 470, 'y': 230},
                 {'id': 'led1', 'kind': 'led', 'label': 'LED', 'x': 470, 'y': 350}]
    led_nets = [{'id': 'led_pin', 'label': 'GPIO17 / LED Drive', 'terminals': ['board:GPIO17', 'r1:1']},
                {'id': 'led', 'label': 'LED Anode', 'terminals': ['r1:2', 'led1:A']}]
    code, parts, nets = PI_BLINK, led_parts, [*led_nets, {'id': 'ground', 'label': 'Ground', 'terminals': ['board:GND', 'led1:K']}]
    notes = ('Run the script: it executes in a Python simulation of RPi.GPIO and gpiozero on a virtual clock, so a one-second sleep takes no real time. '
             'Predict the blink frequency, then measure GPIO17 in Signals. This is not a Raspberry Pi: there is no Linux, threading, I2C or SPI.')
    if body.template == 'button':
        code = PI_BUTTON
        parts = [{'id': 'button1', 'kind': 'button', 'label': 'Push Button', 'x': 470, 'y': 110}, *led_parts]
        nets = [*led_nets, {'id': 'button_pin', 'label': 'GPIO2 / Input Pull-Up', 'terminals': ['board:GPIO2', 'button1:1']},
                {'id': 'ground', 'label': 'Ground', 'terminals': ['board:GND', 'button1:2', 'led1:K']}]
        notes = ('Hold the button in the circuit view while the script runs: GPIO2 is pulled to ground and the gpiozero callback lights the LED on GPIO17. '
                 'Compare the two pins in Signals. The simulation models the pull-up and callbacks, not contact bounce.')
    if body.template == 'servo':
        code, parts, nets = PI_SERVO, [SERVO_PART], servo_nets('GPIO18')
        notes = ('Run the script and watch the servo horn: the angle is derived from the pulse width on GPIO18, using 544-2400 us for 0-180 degrees. '
                 'Measure the pulse in Signals. The simulation does not model motor speed, load or current; a real servo needs its own supply for heavy loads.')
    if body.template == 'buzzer':
        code, parts, nets = PI_BUZZER, [BUZZER_PART], buzzer_nets('GPIO18')
        notes = ('Run the script and turn on the buzzer sound in the circuit view. The pitch comes from the measured frequency on GPIO18. '
                 'This models a passive buzzer; an active buzzer would sound on a steady HIGH.')
    if body.template == 'empty':
        return ProjectContent(name=body.name, boardId=body.boardId, files=[{'name': 'main.py', 'content': ''}], notes=notes)
    return ProjectContent(name=body.name, boardId=body.boardId, files=[{'name': 'main.py', 'content': code}],
                          circuit={'parts': parts, 'nets': nets}, notes=notes)


def template(body: NewProject):
    if body.boardId == 'pi4':
        return pi_template(body)
    code = 'void setup() {\n  pinMode(LED_BUILTIN, OUTPUT);\n  Serial.begin(9600);\n}\n\nvoid loop() {\n  digitalWrite(LED_BUILTIN, HIGH);\n  Serial.println("LED on");\n  delay(1000);\n  digitalWrite(LED_BUILTIN, LOW);\n  Serial.println("LED off");\n  delay(1000);\n}\n'
    circuit = {'parts': [], 'nets': []}
    if body.template == 'button':
        code = 'void setup() {\n  pinMode(2, INPUT_PULLUP);\n  pinMode(LED_BUILTIN, OUTPUT);\n  Serial.begin(9600);\n}\n\nvoid loop() {\n  const bool pressed = digitalRead(2) == LOW;\n  digitalWrite(LED_BUILTIN, pressed);\n  Serial.println(pressed ? "Pressed" : "Released");\n  delay(100);\n}\n'
        circuit = {'parts': [{'id': 'button1', 'kind': 'button', 'label': 'Push Button', 'x': 500, 'y': 140}],
                   'nets': [{'id': 'input', 'label': 'D2 / Input Pull-Up', 'terminals': ['board:D2', 'button1:1']},
                            {'id': 'ground', 'label': 'Ground', 'terminals': ['board:GND', 'button1:2']}]}
    if body.template == 'dimmer':
        code = DIMMER_SKETCH
        circuit = {'parts': [{'id': 'pot1', 'kind': 'potentiometer', 'label': 'Potentiometer', 'value': '10 kΩ', 'x': 470, 'y': 110},
                             {'id': 'r1', 'kind': 'resistor', 'label': 'Resistor', 'value': '330 Ω', 'x': 470, 'y': 230},
                             {'id': 'led1', 'kind': 'led', 'label': 'LED', 'x': 470, 'y': 350}],
                   'nets': [{'id': 'supply', 'label': '5V', 'terminals': ['board:5V', 'pot1:2']},
                            {'id': 'ground', 'label': 'Ground', 'terminals': ['board:GND', 'pot1:1', 'led1:K']},
                            {'id': 'wiper', 'label': 'A0 / Wiper', 'terminals': ['board:A0', 'pot1:W']},
                            {'id': 'pwm', 'label': 'D9 / PWM', 'terminals': ['board:D9', 'r1:1']},
                            {'id': 'led', 'label': 'LED Anode', 'terminals': ['r1:2', 'led1:A']}]}
    dependencies = []
    if body.template == 'servo':
        code = SERVO_SKETCH
        dependencies = [{'name': 'Servo', 'version': '1.3.0'}]
        circuit = {'parts': [{'id': 'pot1', 'kind': 'potentiometer', 'label': 'Potentiometer', 'value': '10 kΩ', 'x': 480, 'y': 110}, SERVO_PART],
                   'nets': [*servo_nets('D9', ground=['pot1:1'], supply=['pot1:2']), {'id': 'wiper', 'label': 'A0 / Wiper', 'terminals': ['board:A0', 'pot1:W']}]}
    if body.template == 'buzzer':
        code = BUZZER_SKETCH
        circuit = {'parts': [BUZZER_PART], 'nets': buzzer_nets('D8')}
    if body.template == 'empty':
        code = 'void setup() {\n}\n\nvoid loop() {\n}\n'
    notes = 'Predict what happens on D13, change the delay, then compare GPIO and serial events. Built-in LED is on the board; it needs no external wire.'
    if body.template == 'dimmer':
        notes = ('Turn the potentiometer slider while the sketch runs. Predict the analogRead value at 0 %, 50 % and 100 %, then check the Serial tab. '
                 'In Signals, measure the D9 PWM frequency and duty cycle and compare the duty with the slider position. Emulated analog input is an ideal voltage divider; no loading or noise is modelled.')
    if body.template == 'servo':
        notes = ('Needs the Servo library: arduino-cli lib install "Servo@1.3.0". Turn the potentiometer and watch the horn; in Signals, check that D9 pulses repeat every 20 ms '
                 'and that the high time grows with the angle. Motor speed, load and current are not modelled; a real servo needs its own supply for heavy loads.')
    if body.template == 'buzzer':
        notes = ('Run the sketch and turn on the buzzer sound in the circuit view. Predict the frequency of each note, then measure D8 in Signals. '
                 'This models a passive buzzer driven by tone(); loudness and the sound of a real transducer are not modelled.')
    return ProjectContent(name=body.name, boardId=body.boardId, files=[{'name': 'sketch.ino', 'content': code}], circuit=circuit, notes=notes, dependencies=dependencies)


@router.get('/projects')
def projects(request: Request, db: Session = Depends(get_db)):
    shown = access.visible(db, access.owner_of(request))
    if shown is not None:
        # A public site lists this browser's projects only, and never turns stray workspaces into projects.
        return [json.loads(row.document) for row in db.scalars(select(ExperimentProject).where(ExperimentProject.id.in_(shown))).all()]
    # Import legacy workspaces without rewriting their files or losing any history.
    for ws in db.scalars(select(Workspace)).all():
        if db.get(ExperimentProject, ws.id):
            continue
        files = repo.list_files(db, ws.id)
        if files:
            content = ProjectContent(name=ws.name if ws.name != 'Untitled' else 'Imported workspace',
                        boardId='pi4' if ws.mode == 'raspberry-pi' else 'uno',
                        files=[{'name': f.name, 'content': f.content, 'type': f.type} for f in files],
                        notes='Imported from the earlier Studio. Legacy wiring is retained in the workspace; rebuild connections in the terminal editor.')
            save_project(db, ws.id, content)
    return [json.loads(row.document) for row in db.scalars(select(ExperimentProject)).all()]


@router.post('/projects', dependencies=[Depends(limit('create')), Depends(room)])
def new_project(body: NewProject, request: Request, db: Session = Depends(get_db)):
    return owned(db, request, create_project(db, template(body)))


# Catalog examples that match a starter template get that template's circuit and notes.
EXAMPLE_TEMPLATES = {'arduino-led-blink': ('uno', 'blink'), 'arduino-button-input': ('uno', 'button'),
                     'arduino-potentiometer-dimmer': ('uno', 'dimmer'), 'raspberry-pi-led-blink': ('pi4', 'blink')}


def _example_file(entry: dict | None, key: str):
    """A file named by a catalog entry, only if it lies inside the examples folder."""
    root = PROJECTS_DIR.parent.parent
    examples = (root / 'examples').resolve()
    path = (root / str((entry or {}).get(key) or '').lstrip('/')).resolve()
    return path if entry and entry.get(key) and path.is_file() and path.is_relative_to(examples) else None


class OpenExample(BaseModel):
    # Studio turns an example's Wokwi diagram.json into a circuit in the browser, with the same code as its Import.
    circuit: Circuit | None = None


@router.post('/examples/{slug}', dependencies=[Depends(limit('create')), Depends(room)])
def open_example(slug: str, request: Request, body: OpenExample | None = None, db: Session = Depends(get_db)):
    """Create a Studio project from a catalog example's source file."""
    entry = next((p for p in _get_projects() if p.get('slug') == slug), None)
    source = _example_file(entry, 'downloadPath')
    if not source:
        raise HTTPException(404, 'Example not found')
    if source.name.endswith('.projectcraft.json'):
        # A ProjectCraft bundle already carries its circuit and notes.
        content = Bundle.model_validate_json(source.read_text(encoding='utf-8')).project
        content.name = entry['title'][:100]
    else:
        board, name = EXAMPLE_TEMPLATES.get(slug, ('pi4' if source.suffix == '.py' else 'uno', 'empty'))
        content = template(NewProject(name=entry['title'][:100], boardId=board, template=name))
        content.files = [Source(name=source.name, content=source.read_text(encoding='utf-8'))]
        if body and body.circuit and _example_file(entry, 'diagramPath'):
            content.circuit = body.circuit
    if not content.dependencies:
        content.dependencies = [Dependency(name=lib['name'], version=lib['version']) for lib in entry.get('libraries') or []]
    content.notes = f'Opened from the catalog example "{entry["title"]}".\n{content.notes}'
    # Validate the whole project again: the circuit came from the browser.
    try:
        content = ProjectContent.model_validate(content.model_dump())
    except ValidationError as exc:
        raise HTTPException(422, exc.errors(include_url=False, include_context=False)) from None
    return owned(db, request, create_project(db, content))


@router.get('/examples/{slug}/diagram')
def example_diagram(slug: str):
    """The Wokwi diagram.json of a catalog example, for Studio to turn into a circuit."""
    entry = next((p for p in _get_projects() if p.get('slug') == slug), None)
    diagram = _example_file(entry, 'diagramPath')
    if not diagram:
        raise HTTPException(404, 'This example has no diagram')
    return json.loads(diagram.read_text(encoding='utf-8'))


@router.post('/import', dependencies=[Depends(limit('create')), Depends(room)])
def import_bundle(body: Bundle, request: Request, db: Session = Depends(get_db)):
    project = owned(db, request, create_project(db, body.project))
    # Imported runs are reference data; never claim they were executed here.
    for source in body.runs:
        allowed = source.model_dump(exclude_none=True)
        import uuid
        run = {**allowed, 'referenceOrigin': allowed.get('referenceOrigin') or allowed['origin'],
               'referenceRunId': allowed.get('referenceRunId') or allowed['id'],
               'id': uuid.uuid4().hex, 'projectId': project.id, 'origin': 'imported', 'valid': False}
        db.add(ExperimentRun(id=run['id'], project_id=project.id, document=json.dumps(run)))
    db.commit()
    return project


@router.get('/projects/{project_id}')
def read_project(project_id: str, db: Session = Depends(get_db)):
    return get_project(db, project_id)


@router.put('/projects/{project_id}', dependencies=[Depends(limit('save'))])
def update_project(project_id: str, body: SaveProject, db: Session = Depends(get_db)):
    return save_project(db, project_id, body.content, body.baseRevision)


@router.delete('/projects/{project_id}')
def remove_project(project_id: str, db: Session = Depends(get_db)):
    delete_project(db, project_id)
    access.release(db, project_id)
    return {'deleted': project_id}


@router.post('/projects/{project_id}/undo', dependencies=[Depends(limit('save'))])
def undo(project_id: str, body: UndoBody, db: Session = Depends(get_db)):
    return step_history(db, project_id, body.baseRevision, 'undo')


@router.post('/projects/{project_id}/redo', dependencies=[Depends(limit('save'))])
def redo(project_id: str, body: UndoBody, db: Session = Depends(get_db)):
    return step_history(db, project_id, body.baseRevision, 'redo')


@router.get('/projects/{project_id}/export')
def export_bundle(project_id: str, db: Session = Depends(get_db)):
    project = get_project(db, project_id)
    runs = [json.loads(r.document) for r in db.scalars(select(ExperimentRun).where(ExperimentRun.project_id == project_id)).all()][-20:]
    for run in runs:
        run.pop('artifact', None)
    return Bundle(project=ProjectContent.model_validate(project.model_dump(include=set(ProjectContent.model_fields))), runs=runs)


@router.get('/projects/{project_id}/wiring-check')
def wiring_check(project_id: str, db: Session = Depends(get_db)):
    """Static comparison of the sketch's pin usage with the saved connections."""
    from app.services.wiring import check_wiring
    project = get_project(db, project_id)
    return {'revision': project.revision, **check_wiring(ProjectContent.model_validate(project.model_dump(include=set(ProjectContent.model_fields))))}


@router.post('/projects/{project_id}/build', dependencies=[Depends(limit('build'))])
async def build(project_id: str, body: RevisionBody, request: Request, db: Session = Depends(get_db)):
    async with one_build(request):
        return await build_project(db, project_id, body.revision)


@router.get('/projects/{project_id}/runs')
def runs(project_id: str, db: Session = Depends(get_db)):
    get_project(db, project_id)
    return sorted([json.loads(r.document) for r in db.scalars(select(ExperimentRun).where(ExperimentRun.project_id == project_id)).all()], key=lambda r: r.get('startedAt', ''), reverse=True)[:20]


@router.get('/projects/{project_id}/patches')
def patches(project_id: str, db: Session = Depends(get_db)):
    get_project(db, project_id)
    return [json.loads(p.document) for p in db.scalars(select(ExperimentPatch).where(ExperimentPatch.project_id == project_id)).all()]


@router.post('/projects/{project_id}/patches', dependencies=[Depends(limit('save'))])
def propose(project_id: str, body: ProposedFiles, db: Session = Depends(get_db)):
    return propose_files(db, project_id, body)


@router.post('/projects/{project_id}/patches/{patch_id}/{action}', dependencies=[Depends(limit('save'))])
def decide(project_id: str, patch_id: str, action: Literal['apply', 'reject'], db: Session = Depends(get_db)):
    return decide_patch(db, project_id, patch_id, action)


class Recording(Contract):
    buildId: str
    events: list[SignalEvent] = Field(max_length=10_000)
    durationUs: float = Field(ge=0, allow_inf_nan=False)
    dropped: int = Field(default=0, ge=0)


SIMULATORS = {
    'uno': {'engine': 'avr8js-atmega328p', 'version': '0.21.1', 'output': 'CPU/peripheral execution; digital model only. No analog electrical solver.'},
    'pi4': {'engine': 'pyodide-rpi-gpio-sim', 'version': '314.0.8', 'output': 'Python run in Pyodide against a simulated RPi.GPIO/gpiozero on a virtual clock. Not Linux or Raspberry Pi hardware.'},
}


@router.post('/projects/{project_id}/recordings', dependencies=[Depends(limit('save'))])
def record(project_id: str, body: Recording, db: Session = Depends(get_db)):
    import uuid
    from app.services.experiments import timestamp
    project = get_project(db, project_id)
    build = db.get(ExperimentRun, body.buildId)
    if not build or build.project_id != project_id:
        raise HTTPException(404, 'Build not found')
    compiled = json.loads(build.document)
    simulator = SIMULATORS.get(compiled.get('boardId'))
    if compiled.get('origin') != 'compiler' or not compiled.get('valid') or not simulator:
        raise HTTPException(400, 'A successful local Uno build or Raspberry Pi syntax check is required')
    times = [e.timeUs for e in body.events]
    if times != sorted(times) or any(t > body.durationUs for t in times):
        raise HTTPException(400, 'Trace events must be ordered within the recording duration')
    run = {'id': uuid.uuid4().hex, 'projectId': project_id, 'sourceRevision': compiled['sourceRevision'],
           'sourceHash': compiled['sourceHash'], 'boardId': compiled['boardId'], 'origin': 'emulator',
           'engine': simulator['engine'], 'engineVersion': simulator['version'], 'status': 'recorded', 'valid': True,
           'buildId': body.buildId, 'toolchain': compiled.get('toolchain', {}), 'dependencies': compiled.get('dependencies', []), 'artifactHash': compiled.get('artifact', {}).get('sha256'),
           'startedAt': timestamp(), 'durationMs': body.durationUs / 1000, 'trace': [e.model_dump(exclude_none=True) for e in body.events],
           'dropped': body.dropped, 'output': simulator['output'], 'diagnostics': []}
    db.add(ExperimentRun(id=run['id'], project_id=project_id, document=json.dumps(run)))
    db.commit()
    return run
