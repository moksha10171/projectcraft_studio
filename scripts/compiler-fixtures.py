"""Generate real firmware for CPU tests outside Git (CLI/core must be installed)."""
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'backend'))
from app.routes.compile import CompileRequest, compile_code
from app.routes.workbench import NewProject, template

# Reads typed lines and stays busy for a while after each, so queued input is exercised.
ECHO = """
void setup() {
  Serial.begin(9600);
  Serial.println("ready");
}

void loop() {
  if (Serial.available()) {
    String name = Serial.readStringUntil('\\n');
    Serial.print("hello ");
    Serial.println(name);
    delay(300);
  }
}
"""


async def main():
    output = Path(sys.argv[1])
    output.mkdir(parents=True, exist_ok=True)
    sources = {}
    for example in ('blink', 'button', 'dimmer', 'servo', 'buzzer'):
        sources[example] = [{'name': f.name, 'content': f.content} for f in template(NewProject(name=example, template=example)).files]
    sources['echo'] = [{'name': 'sketch.ino', 'content': ECHO}]
    for example, files in sources.items():
        result = await compile_code(CompileRequest(files=files, includeArtifact=True))
        if not result['valid'] or not result.get('artifact'):
            raise RuntimeError(result['output'])
        (output / f'{example}.hex').write_text(result['artifact']['content'])
        print(example, result['artifact']['sha256'])


asyncio.run(main())
