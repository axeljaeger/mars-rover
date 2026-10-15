import axios from 'axios';

describe('GET /docs-json', () => {
  it('should expose the OpenAPI document', async () => {
    const res = await axios.get('/docs-json');

    expect(res.status).toBe(200);
    expect(res.data.info.title).toBe('Mars Rover API');
  });
});
