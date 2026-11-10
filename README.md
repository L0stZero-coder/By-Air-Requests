# By Air Requests

Submit products for air delivery on a shared local-network board. New cards are yellow and pending. Open a card to see its details and select **Ordered** for green or **Rejected** for red.

## Run on the host computer

Install Node.js 24 or later, then run this command from the repository folder.

```powershell
npm start
```

- On the host computer, open [http://localhost:4180](http://localhost:4180).
- On another device, use the host computer's LAN IPv4 address and port 4180. On Windows, run `ipconfig` to find that address. The Wi-Fi device must be able to reach the host, including when the host is connected by Ethernet.
- If Windows Firewall blocks access, have a Windows administrator allow inbound TCP port 4180 from the intended local subnet. Keep the host running and avoid router port forwarding.

The board is designed for a trusted local network. Anyone who can reach it can view requests, submit products, and change their status. Changes from another device appear within about five seconds.

Requests are stored in `data/requests.sqlite` on the host. To back up the data, stop the server and copy that file. The database is excluded from Git.

`PORT` and `HOST` override the defaults of `4180` and `0.0.0.0`. To serve only the host computer, set `HOST=127.0.0.1` before starting.
